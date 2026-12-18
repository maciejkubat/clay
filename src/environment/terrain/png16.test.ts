import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { decodeGrayscale16Png } from './png16';

async function encode(width: number, height: number, data: Uint16Array): Promise<ArrayBuffer> {
  const png = await sharp(data, { raw: { width, height, channels: 1 } })
    .toColourspace('grey16')
    .png({ adaptiveFiltering: true })
    .toBuffer();
  return png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength);
}

describe('decodeGrayscale16Png', () => {
  it('decodes 16-bit samples exactly (all PNG row filters)', async () => {
    const width = 67;
    const height = 41;
    const data = new Uint16Array(width * height);
    // Gradients, noise and steps exercise the Sub/Up/Average/Paeth filters
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        data[y * width + x] = (x * 977 + y * 1543 + (((x * y * 2654435761) >>> 0) % 4096)) & 0xffff;
      }
    }
    data[0] = 0;
    data[1] = 65535;
    const image = await decodeGrayscale16Png(await encode(width, height, data));
    expect(image.width).toBe(width);
    expect(image.height).toBe(height);
    expect(Array.from(image.data)).toEqual(Array.from(data));
  });

  it('decodes the shipped countryside heightmap', async () => {
    const file = readFileSync('public/assets/terrain/countryside/terrain_countryside_Height.png');
    const image = await decodeGrayscale16Png(
      file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
    );
    expect([image.width, image.height]).toEqual([1025, 1025]);
    // The generator flattens the shooting ground at the centre to 20 m (heightScale 120 m)
    const centreMetres = (image.data[512 * 1025 + 512]! / 65535) * 120;
    expect(centreMetres).toBeCloseTo(20, 0);
  });

  it('rejects non-PNG data and unsupported formats', async () => {
    await expect(decodeGrayscale16Png(new ArrayBuffer(16))).rejects.toThrow('Not a PNG');
    const rgb = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#fff' } })
      .png()
      .toBuffer();
    await expect(
      decodeGrayscale16Png(rgb.buffer.slice(rgb.byteOffset, rgb.byteOffset + rgb.byteLength)),
    ).rejects.toThrow(/expected 16-bit grayscale/);
  });
});
