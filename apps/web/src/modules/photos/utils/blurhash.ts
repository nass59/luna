// Blurhash -> a tiny image the browser can show before the photo arrives, built on
// the server so the placeholder costs zero client JavaScript (SPEC: public JS budget).
// The decoded image is only 16 px wide: the browser stretches it with smoothing,
// which is exactly the blur we want, and the data URL stays under ~1 KB.
import { decode } from 'blurhash';

const PLACEHOLDER_WIDTH = 16;

// BMP, because it's the simplest format browsers display: a fixed 54-byte header
// then raw pixels, no compression. Writing a PNG would need zlib + CRCs for no
// visible gain at 16 px.
// Layout: 14-byte file header + 40-byte info header, then rows of BGR pixels, each
// row padded to a multiple of 4 bytes.
export function encodeBmp(rgba: Uint8ClampedArray, width: number, height: number) {
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowSize * height;
  const bmp = new Uint8Array(54 + pixelBytes);
  const view = new DataView(bmp.buffer);

  // File header. BMP stores numbers little-endian (the `true` argument).
  bmp.set([0x42, 0x4d]); // "BM"
  view.setUint32(2, bmp.length, true); // file size
  view.setUint32(10, 54, true); // where the pixels start
  // Info header (BITMAPINFOHEADER).
  view.setUint32(14, 40, true); // header size
  view.setInt32(18, width, true);
  // Negative height = rows stored top to bottom, the order decode() gives us.
  view.setInt32(22, -height, true);
  view.setUint16(26, 1, true); // colour planes, always 1
  view.setUint16(28, 24, true); // bits per pixel: 8 each for B, G, R
  view.setUint32(34, pixelBytes, true); // compression (offset 30) stays 0 = none

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      const to = 54 + y * rowSize + x * 3;
      // RGBA in, BGR out (alpha dropped: photos are opaque).
      bmp[to] = rgba[from + 2] ?? 0;
      bmp[to + 1] = rgba[from + 1] ?? 0;
      bmp[to + 2] = rgba[from] ?? 0;
    }
  }

  return bmp;
}

export function blurhashToDataUrl(hash: string, width: number, height: number) {
  const w = PLACEHOLDER_WIDTH;
  // Same aspect ratio as the photo, so the blur isn't stretched unevenly.
  const h = Math.max(1, Math.round((w * height) / width));
  const bmp = encodeBmp(decode(hash, w, h), w, h);

  return `data:image/bmp;base64,${Buffer.from(bmp).toString('base64')}`;
}
