/**
 * glTF optimization pipeline (T-12.3.3). See docs/asset-guidelines.md §8.
 *
 * Per document: dedup -> instance -> weld -> resample -> prune -> texture resize ->
 * KTX2 (UASTC for data maps, ETC1S for color) or WebP fallback -> Meshopt (or Draco).
 */
import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { Logger, NodeIO, type Document, type Transform } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  dedup,
  draco,
  instance,
  meshopt,
  prune,
  resample,
  textureCompress,
  weld,
} from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

export type TextureMode = 'ktx2' | 'webp' | 'keep';
export type GeometryCompression = 'meshopt' | 'draco' | 'none';

export interface PipelineOptions {
  /** Longest texture edge in pixels. Default 2048. */
  maxTextureSize?: number;
  /** 'ktx2' requires KTX-Software 4.4+ on PATH (see `isKtxAvailable`). Default 'ktx2'. */
  textures?: TextureMode;
  geometry?: GeometryCompression;
  logger?: Logger;
}

/** Texture slots holding linear data that must stay high quality (UASTC / lossless WebP). */
export const DATA_TEXTURE_SLOTS = /^(normalTexture|occlusionTexture|metallicRoughnessTexture)$/;
/** Everything else (base color, emissive, extension color slots). */
export const COLOR_TEXTURE_SLOTS =
  /^(?!normalTexture$|occlusionTexture$|metallicRoughnessTexture$)/;

let ioPromise: Promise<NodeIO> | undefined;

/** NodeIO with all extensions and the Meshopt/Draco codecs registered (created once). */
export function createIO(): Promise<NodeIO> {
  ioPromise ??= (async () => {
    await MeshoptDecoder.ready;
    await MeshoptEncoder.ready;
    return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder,
      'draco3d.decoder': await draco3d.createDecoderModule(),
      'draco3d.encoder': await draco3d.createEncoderModule(),
    });
  })();
  return ioPromise;
}

/**
 * Version of the installed KTX-Software CLI (`ktx`), or undefined if it is missing.
 * Checked directly (instead of gltf-transform's checkKTXSoftware) to keep the output quiet.
 */
export function getKtxVersion(): string | undefined {
  const result = spawnSync('ktx', ['--version'], { encoding: 'utf8', stdio: 'pipe' });
  if (result.error || result.status !== 0) return undefined;
  return /v?(\d+\.\d+\.\d+)/.exec(result.stdout)?.[1];
}

/** True if KTX-Software 4.4+ (required by gltf-transform's toktx) is installed. */
export function isKtxAvailable(): boolean {
  const version = getKtxVersion();
  if (!version) return false;
  const [major = 0, minor = 0] = version.split('.').map(Number);
  return major > 4 || (major === 4 && minor >= 4);
}

/** Size of a .glb, or of a .gltf plus its external buffers and images. */
export async function sourceBytes(path: string): Promise<number> {
  let bytes = statSync(path).size;
  if (extname(path).toLowerCase() !== '.gltf') return bytes;
  const json = JSON.parse(await readFile(path, 'utf8')) as {
    buffers?: { uri?: string }[];
    images?: { uri?: string }[];
  };
  for (const { uri } of [...(json.buffers ?? []), ...(json.images ?? [])]) {
    if (!uri || uri.startsWith('data:')) continue;
    try {
      bytes += statSync(resolve(dirname(path), decodeURI(uri))).size;
    } catch {
      // Missing side file: io.read() reports it
    }
  }
  return bytes;
}

async function textureTransforms(mode: TextureMode, maxSize: number): Promise<Transform[]> {
  if (mode === 'keep') return [];

  // Fit within maxSize first (keeps aspect ratio), then encode
  const transforms: Transform[] = [textureCompress({ encoder: sharp, resize: [maxSize, maxSize] })];

  if (mode === 'ktx2') {
    // Imported lazily: the CLI package sets up a command-line program on import
    const { toktx, Mode } = await import('@gltf-transform/cli');
    transforms.push(
      toktx({
        encoder: sharp,
        mode: Mode.UASTC,
        slots: DATA_TEXTURE_SLOTS,
        level: 2,
        rdo: true,
        rdoLambda: 4,
        zstd: 18,
        resize: 'nearest-pot',
      }),
      toktx({
        encoder: sharp,
        mode: Mode.ETC1S,
        slots: COLOR_TEXTURE_SLOTS,
        quality: 255,
        compression: 2,
        resize: 'nearest-pot',
      }),
    );
  } else {
    transforms.push(
      textureCompress({
        encoder: sharp,
        targetFormat: 'webp',
        slots: DATA_TEXTURE_SLOTS,
        lossless: true,
      }),
      textureCompress({
        encoder: sharp,
        targetFormat: 'webp',
        slots: COLOR_TEXTURE_SLOTS,
        quality: 90,
      }),
    );
  }
  return transforms;
}

function geometryTransforms(mode: GeometryCompression): Transform[] {
  switch (mode) {
    case 'meshopt':
      return [meshopt({ encoder: MeshoptEncoder, level: 'medium' })];
    case 'draco':
      return [draco({ method: 'edgebreaker' })];
    case 'none':
      return [];
  }
}

/** Runs the full pipeline on an in-memory document. */
export async function optimizeDocument(
  doc: Document,
  options: PipelineOptions = {},
): Promise<Document> {
  if (options.logger) doc.setLogger(options.logger);
  await doc.transform(
    dedup(),
    instance({ min: 2 }),
    weld(),
    resample(),
    prune(),
    ...(await textureTransforms(options.textures ?? 'ktx2', options.maxTextureSize ?? 2048)),
    ...geometryTransforms(options.geometry ?? 'meshopt'),
  );
  return doc;
}

export interface OptimizeResult {
  inputBytes: number;
  outputBytes: number;
  textures: number;
  meshes: number;
  triangles: number;
}

/** Reads a .gltf/.glb file, optimizes it and writes a .glb. */
export async function optimizeFile(
  inputPath: string,
  outputPath: string,
  options: PipelineOptions = {},
): Promise<OptimizeResult> {
  const io = await createIO();
  const doc = await io.read(inputPath);
  await optimizeDocument(doc, options);
  const glb = await io.writeBinary(doc);
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, glb);

  const root = doc.getRoot();
  return {
    inputBytes: await sourceBytes(inputPath),
    outputBytes: glb.byteLength,
    textures: root.listTextures().length,
    meshes: root.listMeshes().length,
    triangles: countTriangles(doc),
  };
}

export function countTriangles(doc: Document): number {
  let triangles = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4) continue; // TRIANGLES only
      const count = prim.getIndices()?.getCount() ?? prim.getAttribute('POSITION')?.getCount() ?? 0;
      triangles += count / 3;
    }
  }
  return triangles;
}

// --- Standalone textures (not inside a glTF), e.g. terrain layers ---

export type StandaloneTextureKind = 'color' | 'data';

/**
 * Standalone images named with a PBR map suffix (asset guidelines §2) are optimized:
 * color maps (BaseColor, Emissive) as lossy WebP, data maps (Normal, ORM) as near-lossless WebP,
 * since lossy WebP's chroma subsampling would bleed between packed channels (errors up to
 * 70/255 on normal maps).
 * Anything else (heightmaps, splat maps, masks) is copied unchanged.
 */
export function standaloneTextureKind(fileName: string): StandaloneTextureKind | undefined {
  const match = /_(BaseColor|Emissive|Normal|ORM)\.(png|jpe?g|webp)$/i.exec(fileName);
  if (!match) return undefined;
  return /^(BaseColor|Emissive)$/i.test(match[1]) ? 'color' : 'data';
}

export interface FolderConfig {
  /** Overrides --max-texture for this folder and below. */
  maxTextureSize?: number;
}

/**
 * Reads the nearest `_pipeline.json` from the file's folder up to `rootDir`. Files starting
 * with `_` are skipped by the pipeline, so the config itself is never copied.
 */
export async function readFolderConfig(file: string, rootDir: string): Promise<FolderConfig> {
  const root = resolve(rootDir);
  for (let dir = dirname(resolve(file)); dir.startsWith(root); dir = dirname(dir)) {
    try {
      return JSON.parse(await readFile(join(dir, '_pipeline.json'), 'utf8')) as FolderConfig;
    } catch {
      // no config here; try the parent
    }
    if (dir === root) break;
  }
  return {};
}

/** Resizes (keeping aspect, never enlarging) and converts a standalone texture to WebP. */
export async function optimizeStandaloneTexture(
  inputPath: string,
  outputPath: string,
  options: { kind: StandaloneTextureKind; maxSize: number },
): Promise<{ inputBytes: number; outputBytes: number; width: number; height: number }> {
  const image = sharp(inputPath).resize({
    width: options.maxSize,
    height: options.maxSize,
    fit: 'inside',
    withoutEnlargement: true,
  });
  const encoded =
    options.kind === 'color'
      ? image.webp({ quality: 90, effort: 5 })
      : // Near-lossless: no chroma subsampling, each channel within ±4/255 (measured), ~half
        // the size of lossless
        image.webp({ nearLossless: true, quality: 40, effort: 5 });
  const { data, info } = await encoded.toBuffer({ resolveWithObject: true });
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, data);
  return {
    inputBytes: statSync(inputPath).size,
    outputBytes: data.byteLength,
    width: info.width,
    height: info.height,
  };
}
