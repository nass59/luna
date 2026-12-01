import { describe, expect, it } from 'vite-plus/test';
import { blurhashToDataUrl, encodeBmp } from './blurhash';

describe('encodeBmp', () => {
  it('writes the header, BGR pixels and row padding', () => {
    // 2x1: red then blue. 2 px * 3 bytes = 6 -> padded to 8 per row.
    const bmp = encodeBmp(new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]), 2, 1);
    const view = new DataView(bmp.buffer);

    expect(bmp.length).toBe(54 + 8);
    expect(String.fromCharCode(bmp[0] ?? 0, bmp[1] ?? 0)).toBe('BM');
    expect(view.getUint32(2, true)).toBe(62);
    expect(view.getInt32(22, true)).toBe(-1); // top-down
    expect([...bmp.subarray(54)]).toEqual([0, 0, 255, 255, 0, 0, 0, 0]);
  });
});

describe('blurhashToDataUrl', () => {
  it('returns a small BMP data URL with the photo aspect ratio', () => {
    // A real hash from the gps.jpg fixture (portrait, 5152x6440).
    const url = blurhashToDataUrl('T58zQD$,0JJVWYaJ00NE}_^RslNZ', 5152, 6440);
    const bmp = Buffer.from(url.split(',')[1] ?? '', 'base64');

    expect(url.startsWith('data:image/bmp;base64,')).toBe(true);
    // 16 wide, 20 tall (16 * 6440 / 5152).
    expect(bmp.readInt32LE(18)).toBe(16);
    expect(bmp.readInt32LE(22)).toBe(-20);
    expect(url.length).toBeLessThan(1500);
  });
});
