/**
 * Optimizes source assets for the game (T-12.3.3).
 *
 *   npm run assets:optimize [-- options]
 *
 * Mirrors `assets-src/` into `public/assets/`: glTF/GLB files go through the optimization
 * pipeline and are written as .glb, everything else (HDR, EXR, JSON, audio...) is copied.
 * Unchanged files are skipped unless --force is given. See docs/asset-guidelines.md §8.
 */
import { copyFile, mkdir, readdir, readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Logger } from '@gltf-transform/core';
import {
  isKtxAvailable,
  optimizeFile,
  optimizeStandaloneTexture,
  readFolderConfig,
  standaloneTextureKind,
  type GeometryCompression,
  type TextureMode,
} from './lib/asset-pipeline.ts';

const HELP = `
Usage: npm run assets:optimize -- [options]

Options:
  --input <dir>         Source folder (default: assets-src)
  --output <dir>        Output folder (default: public/assets)
  --max-texture <px>    Longest texture edge (default: 2048)
  --draco               Use Draco instead of Meshopt geometry compression
  --no-ktx2             Encode textures as WebP instead of KTX2
  --require-ktx2        Fail if KTX-Software is missing instead of falling back to WebP
  --force               Rebuild all files, even if the output is up to date
  --verbose             Show gltf-transform log output
  -h, --help            Show this help
`;

const MODEL_EXTENSIONS = new Set(['.gltf', '.glb']);
// Side files of .gltf sources; they are embedded into the output .glb
const GLTF_SIDECAR_EXTENSIONS = new Set(['.bin', '.png', '.jpg', '.jpeg', '.webp', '.ktx2']);
const IGNORED = /(^|[\\/])(\.|_)|\.(blend\d*|spp|psd|tmp|md)$/i;

const { values: args } = parseArgs({
  options: {
    input: { type: 'string', default: 'assets-src' },
    output: { type: 'string', default: 'public/assets' },
    'max-texture': { type: 'string', default: '2048' },
    draco: { type: 'boolean', default: false },
    'no-ktx2': { type: 'boolean', default: false },
    'require-ktx2': { type: 'boolean', default: false },
    force: { type: 'boolean', default: false },
    verbose: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (args.help) {
  console.log(HELP);
  process.exit(0);
}

const inputDir = resolve(args.input);
const outputDir = resolve(args.output);
const maxTextureSize = Number(args['max-texture']);
if (!Number.isInteger(maxTextureSize) || maxTextureSize < 1) {
  fail(`--max-texture must be a positive integer, got "${args['max-texture']}"`);
}

async function* walk(dir: string): AsyncGenerator<string> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (IGNORED.test(entry.name)) continue;
    if (entry.isDirectory()) yield* walk(path);
    else if (entry.isFile()) yield path;
  }
}

async function isUpToDate(input: string, output: string): Promise<boolean> {
  try {
    const [src, out] = await Promise.all([stat(input), stat(output)]);
    return out.mtimeMs >= src.mtimeMs;
  } catch {
    return false;
  }
}

/** Sources that sit next to a .gltf are its buffers/images, not standalone assets. */
async function collectGltfSidecars(files: string[]): Promise<Set<string>> {
  const sidecars = new Set<string>();
  for (const file of files.filter((f) => extname(f).toLowerCase() === '.gltf')) {
    const json = JSON.parse(await readFile(file, 'utf8')) as {
      buffers?: { uri?: string }[];
      images?: { uri?: string }[];
    };
    for (const { uri } of [...(json.buffers ?? []), ...(json.images ?? [])]) {
      if (uri && !uri.startsWith('data:')) sidecars.add(resolve(dirname(file), decodeURI(uri)));
    }
  }
  return sidecars;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${(bytes / 1024 ** 2).toFixed(2)} MB`;
}

function fail(message: string): never {
  console.error(`\x1b[31merror\x1b[0m ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  try {
    await stat(inputDir);
  } catch {
    fail(`input folder not found: ${relative(process.cwd(), inputDir)}`);
  }

  let textures: TextureMode = args['no-ktx2'] ? 'webp' : 'ktx2';
  if (textures === 'ktx2' && !isKtxAvailable()) {
    if (args['require-ktx2']) {
      fail(
        'KTX-Software 4.4+ (`ktx` command) not found. Install it from https://github.com/KhronosGroup/KTX-Software/releases',
      );
    }
    console.warn(
      '\x1b[33mwarning\x1b[0m KTX-Software 4.4+ not found: textures will be WebP instead of KTX2.\n' +
        '        Install it from https://github.com/KhronosGroup/KTX-Software/releases (required for release builds).',
    );
    textures = 'webp';
  }
  const geometry: GeometryCompression = args.draco ? 'draco' : 'meshopt';
  const logger = new Logger(args.verbose ? Logger.Verbosity.INFO : Logger.Verbosity.WARN);

  const files: string[] = [];
  for await (const file of walk(inputDir)) files.push(file);
  const sidecars = await collectGltfSidecars(files);

  let optimized = 0;
  let copied = 0;
  let skipped = 0;
  let failed = 0;
  let totalIn = 0;
  let totalOut = 0;

  console.log(
    `Optimizing ${relative(process.cwd(), inputDir)} -> ${relative(process.cwd(), outputDir)}`,
  );
  console.log(`  textures: ${textures}, max ${maxTextureSize}px | geometry: ${geometry}\n`);

  for (const file of files) {
    const rel = relative(inputDir, file);
    const ext = extname(file).toLowerCase();

    if (sidecars.has(file) && GLTF_SIDECAR_EXTENSIONS.has(ext)) continue;

    if (MODEL_EXTENSIONS.has(ext)) {
      const out = join(outputDir, rel.slice(0, -ext.length) + '.glb');
      if (!args.force && (await isUpToDate(file, out))) {
        skipped++;
        continue;
      }
      try {
        const config = await readFolderConfig(file, inputDir);
        const r = await optimizeFile(file, out, {
          maxTextureSize: config.maxTextureSize ?? maxTextureSize,
          textures,
          geometry,
          logger,
        });
        optimized++;
        totalIn += r.inputBytes;
        totalOut += r.outputBytes;
        const ratio = r.inputBytes > 0 ? Math.round((1 - r.outputBytes / r.inputBytes) * 100) : 0;
        console.log(
          `  \x1b[32m✓\x1b[0m ${rel}  ${formatBytes(r.inputBytes)} -> ${formatBytes(r.outputBytes)} (-${ratio}%)` +
            `  ${r.meshes} meshes, ${Math.round(r.triangles).toLocaleString('en')} tris, ${r.textures} textures`,
        );
      } catch (error) {
        failed++;
        console.error(
          `  \x1b[31m✗\x1b[0m ${rel}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    } else if (standaloneTextureKind(file)) {
      const out = join(outputDir, rel.slice(0, -ext.length) + '.webp');
      if (!args.force && (await isUpToDate(file, out))) {
        skipped++;
        continue;
      }
      try {
        const config = await readFolderConfig(file, inputDir);
        const maxSize = config.maxTextureSize ?? maxTextureSize;
        const kind = standaloneTextureKind(file)!;
        const r = await optimizeStandaloneTexture(file, out, { kind, maxSize });
        optimized++;
        totalIn += r.inputBytes;
        totalOut += r.outputBytes;
        console.log(
          `  [32m✓[0m ${rel}  ${formatBytes(r.inputBytes)} -> ${formatBytes(r.outputBytes)}` +
            `  ${r.width}x${r.height} webp (${kind === 'color' ? 'lossy' : 'near-lossless'})`,
        );
      } catch (error) {
        failed++;
        console.error(
          `  [31m✗[0m ${rel}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    } else {
      const out = join(outputDir, rel);
      if (!args.force && (await isUpToDate(file, out))) {
        skipped++;
        continue;
      }
      await mkdir(dirname(out), { recursive: true });
      await copyFile(file, out);
      copied++;
      console.log(`  → ${rel} (copied)`);
    }
  }

  console.log(
    `\n${optimized} optimized, ${copied} copied, ${skipped} up to date` +
      (failed ? `, \x1b[31m${failed} failed\x1b[0m` : '') +
      (optimized ? `  |  ${formatBytes(totalIn)} -> ${formatBytes(totalOut)}` : ''),
  );
  if (failed) process.exit(1);
}

await main();
