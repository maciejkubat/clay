import { Document, type Texture } from '@gltf-transform/core';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  COLOR_TEXTURE_SLOTS,
  countTriangles,
  createIO,
  DATA_TEXTURE_SLOTS,
  optimizeDocument,
} from './asset-pipeline.ts';

// Noise, not a solid color: prune() replaces solid-color textures with material factors
async function png(width: number, height: number, mean: number): Promise<Uint8Array> {
  const buffer = await sharp({
    create: {
      width,
      height,
      channels: 3,
      background: '#000',
      noise: { type: 'gaussian', mean, sigma: 30 },
    },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buffer);
}

/** A tiny scene: one textured quad mesh used by three nodes, plus a duplicate material. */
async function makeSampleDocument(): Promise<Document> {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const position = doc
    .createAccessor()
    .setType('VEC3')
    .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]))
    .setBuffer(buffer);
  const uv = doc
    .createAccessor()
    .setType('VEC2')
    .setArray(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]))
    .setBuffer(buffer);
  const indices = doc
    .createAccessor()
    .setType('SCALAR')
    .setArray(new Uint16Array([0, 1, 2, 0, 2, 3]))
    .setBuffer(buffer);

  const baseColor = doc
    .createTexture('prop_test_BaseColor')
    .setMimeType('image/png')
    .setImage(await png(300, 200, 140));
  const normal = doc
    .createTexture('prop_test_Normal')
    .setMimeType('image/png')
    .setImage(await png(256, 256, 128));

  const material = doc
    .createMaterial('M_test')
    .setBaseColorTexture(baseColor)
    .setNormalTexture(normal);
  doc.createMaterial('M_test_duplicate').setBaseColorTexture(baseColor).setNormalTexture(normal);

  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', position)
    .setAttribute('TEXCOORD_0', uv)
    .setIndices(indices)
    .setMaterial(material);
  const mesh = doc.createMesh('prop_test_LOD0').addPrimitive(prim);

  const scene = doc.createScene();
  for (let i = 0; i < 3; i++) {
    scene.addChild(
      doc
        .createNode(`prop_test_${i}`)
        .setMesh(mesh)
        .setTranslation([i * 2, 0, 0]),
    );
  }
  return doc;
}

function textureNamed(doc: Document, prefix: string): Texture {
  const texture = doc
    .getRoot()
    .listTextures()
    .find((t) => t.getName().startsWith(prefix));
  if (!texture) throw new Error(`texture ${prefix} not found`);
  return texture;
}

describe('asset pipeline', () => {
  it('splits texture slots into data and color groups', () => {
    for (const slot of ['normalTexture', 'occlusionTexture', 'metallicRoughnessTexture']) {
      expect(DATA_TEXTURE_SLOTS.test(slot)).toBe(true);
      expect(COLOR_TEXTURE_SLOTS.test(slot)).toBe(false);
    }
    for (const slot of ['baseColorTexture', 'emissiveTexture', 'sheenColorTexture']) {
      expect(DATA_TEXTURE_SLOTS.test(slot)).toBe(false);
      expect(COLOR_TEXTURE_SLOTS.test(slot)).toBe(true);
    }
  });

  it('optimizes a document: instancing, texture resize + WebP, Meshopt, round-trips as GLB', async () => {
    const doc = await makeSampleDocument();
    await optimizeDocument(doc, { textures: 'webp', maxTextureSize: 128, geometry: 'meshopt' });

    const root = doc.getRoot();
    const used = root.listExtensionsUsed().map((e) => e.extensionName);
    expect(used).toEqual(
      expect.arrayContaining([
        'EXT_meshopt_compression',
        'EXT_texture_webp',
        'EXT_mesh_gpu_instancing',
      ]),
    );
    expect(root.listMaterials()).toHaveLength(1); // duplicate material removed by dedup

    const baseColor = textureNamed(doc, 'prop_test_BaseColor');
    expect(baseColor.getMimeType()).toBe('image/webp');
    const { width = 0, height = 0, format } = await sharp(baseColor.getImage()!).metadata();
    expect(format).toBe('webp');
    expect(Math.max(width, height)).toBeLessThanOrEqual(128);
    expect(width / height).toBeCloseTo(1.5, 1); // aspect ratio kept

    // Round trip through GLB with the Meshopt decoder
    const io = await createIO();
    const glb = await io.writeBinary(doc);
    const reloaded = await io.readBinary(glb);
    expect(countTriangles(reloaded)).toBe(2);
    expect(reloaded.getRoot().listTextures()).toHaveLength(2);
  });

  it('can leave textures untouched and skip geometry compression', async () => {
    const doc = await makeSampleDocument();
    await optimizeDocument(doc, { textures: 'keep', geometry: 'none' });
    expect(textureNamed(doc, 'prop_test_BaseColor').getMimeType()).toBe('image/png');
    const used = doc
      .getRoot()
      .listExtensionsUsed()
      .map((e) => e.extensionName);
    expect(used).not.toContain('EXT_meshopt_compression');
  });
});
