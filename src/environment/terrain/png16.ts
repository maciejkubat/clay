export interface Grayscale16Image {
  width: number;
  height: number;
  /** Row-major samples, 0..65535. */
  data: Uint16Array;
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/**
 * Decodes a 16-bit grayscale PNG (heightmaps). Browsers can't do this through <img>/canvas,
 * which reduce images to 8 bits per channel. Uses the native DecompressionStream for the
 * zlib data, so no dependency is needed.
 *
 * Supports color type 0 (grayscale), bit depth 16, no interlacing: what the terrain
 * generator and most terrain tools export.
 */
export async function decodeGrayscale16Png(buffer: ArrayBuffer): Promise<Grayscale16Image> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  if (!SIGNATURE.every((b, i) => bytes[i] === b)) throw new Error('Not a PNG file');

  let width = 0;
  let height = 0;
  const idat: Uint8Array[] = [];
  for (let offset = 8; offset < bytes.length;) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(offset + 8);
      height = view.getUint32(offset + 12);
      const [bitDepth, colorType, , , interlace] = data.subarray(8, 13);
      if (bitDepth !== 16 || colorType !== 0 || interlace !== 0) {
        throw new Error(
          `Unsupported PNG (bit depth ${bitDepth}, color type ${colorType}, interlace ${interlace}); ` +
            'expected 16-bit grayscale without interlacing',
        );
      }
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  if (!width || !height || idat.length === 0) throw new Error('PNG is missing IHDR or IDAT');

  const raw = await inflate(idat);
  const stride = width * 2;
  if (raw.length < height * (stride + 1)) throw new Error('PNG image data is truncated');

  // Undo per-row filters (bytes per pixel = 2)
  const pixels = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const value = raw[src + x]!;
      const left = x >= 2 ? pixels[dst + x - 2]! : 0;
      const up = y > 0 ? pixels[dst - stride + x]! : 0;
      const upLeft = y > 0 && x >= 2 ? pixels[dst - stride + x - 2]! : 0;
      let predictor: number;
      switch (filter) {
        case 0:
          predictor = 0;
          break;
        case 1:
          predictor = left;
          break;
        case 2:
          predictor = up;
          break;
        case 3:
          predictor = (left + up) >> 1;
          break;
        case 4:
          predictor = paeth(left, up, upLeft);
          break;
        default:
          throw new Error(`Invalid PNG filter type ${filter} in row ${y}`);
      }
      pixels[dst + x] = (value + predictor) & 0xff;
    }
  }

  // Big-endian 16-bit samples
  const data = new Uint16Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = (pixels[i * 2]! << 8) | pixels[i * 2 + 1]!;
  return { width, height, data };
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

async function inflate(chunks: Uint8Array[]): Promise<Uint8Array> {
  const stream = new Blob(chunks as BlobPart[])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
