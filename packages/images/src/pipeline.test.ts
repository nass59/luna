// Pipeline tests (SPEC: testing → Pipeline). Two suites:
// - synthetic: images built here with sharp, each carrying exactly the property under
//   test (GPS, Display P3, EXIF rotation). Runs everywhere, CI included, no binaries in git.
// - real fixtures: your camera files in ~/Pictures/luna-fixtures (outside the repo).
//   Skipped when the folder is missing (CI); adds the large file and the size budget.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isBlurhashValid } from 'blurhash';
import sharp from 'sharp';
import { describe, expect, it } from 'vite-plus/test';
import { PUBLIC_WIDTHS } from './index';
import { processImage, targetWidths, type Derivative } from './pipeline';

type Rgb = { r: number; g: number; b: number };

// A solid-colour JPEG. Solid on purpose: lossy encoders keep a flat colour within a
// few levels, so pixel checks stay exact enough to compare.
const solid = (width: number, height: number, background: Rgb) =>
  sharp({ create: { width, height, channels: 3, background } });

// Decodes one pixel of an encoded image (AVIF or WebP) back to RGB.
async function pixelAt(data: Buffer, x: number, y: number): Promise<Rgb> {
  const { data: px, info } = await sharp(data).raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;

  return { r: px[i] ?? -1, g: px[i + 1] ?? -1, b: px[i + 2] ?? -1 };
}

// The largest per-channel gap between two colours (0 = identical).
const colourDistance = (a: Rgb, b: Rgb) =>
  Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));

const find = (ds: Derivative[], format: string, width: number) => {
  const d = ds.find((x) => x.format === format && x.width === width);
  if (!d) {
    throw new Error(`no ${format} ${width}`);
  }

  return d;
};

describe('targetWidths', () => {
  it('keeps only the widths the original can fill', () => {
    expect(targetWidths(6000)).toEqual([480, 960, 1600, 2400]);
    expect(targetWidths(1600)).toEqual([480, 960, 1600]);
  });

  it('falls back to the original width for tiny images', () => {
    expect(targetWidths(300)).toEqual([300]);
  });
});

describe('processImage (synthetic)', () => {
  it('writes AVIF + WebP at every public width, with exact widths and no metadata', async () => {
    // GPS written into the EXIF, as a phone or a GPS-equipped camera would.
    // Rationals as "numerator/denominator": 48° 51' 48.8" N, 2° 19' 41" E.
    const input = await solid(2600, 1700, { r: 90, g: 120, b: 160 })
      .withExif({
        IFD3: {
          GPSLatitudeRef: 'N',
          GPSLatitude: '48/1 51/1 488/10',
          GPSLongitudeRef: 'E',
          GPSLongitude: '2/1 19/1 41/1',
        },
      })
      .jpeg()
      .toBuffer();

    const result = await processImage(input);

    // GPS reached the DB fields...
    expect(result.lat).toBeCloseTo(48.86356, 4);
    expect(result.lng).toBeCloseTo(2.32806, 4);
    expect(result.derivatives).toHaveLength(PUBLIC_WIDTHS.length * 2);

    for (const d of result.derivatives) {
      const meta = await sharp(d.data).metadata();
      // sharp reports AVIF as its container, HEIF, with the AV1 codec inside.
      expect(meta.format).toBe(d.format === 'avif' ? 'heif' : 'webp');
      expect(meta.width).toBe(d.width);
      // ...but never reached a public file: no EXIF block at all, so no GPS.
      expect(meta.exif).toBeUndefined();
      expect(d.hash).toBe(createHash('sha256').update(d.data).digest('hex').slice(0, 16));
    }
  });

  it('is deterministic: same input, same hashes (what makes R2 keys idempotent)', async () => {
    const input = await solid(600, 400, { r: 10, g: 200, b: 90 }).jpeg().toBuffer();
    const [a, b] = await Promise.all([processImage(input), processImage(input)]);

    expect(a.derivatives.map((d) => d.hash)).toEqual(b.derivatives.map((d) => d.hash));
  });

  it('converts Display P3 to sRGB using the embedded profile', async () => {
    // Round trip: start from a known sRGB colour, convert it to P3 numbers and tag the
    // file as P3 (what a wide-gamut export looks like). The pipeline must land back on
    // the original sRGB colour.
    const srgb = { r: 220, g: 80, b: 40 };
    const p3File = await solid(600, 400, srgb)
      .withIccProfile('p3')
      .jpeg({ quality: 100 })
      .toBuffer();
    // Sanity check on the fixture itself: the stored P3 numbers (~204, 90, 54) must
    // differ from the sRGB ones, otherwise this test couldn't tell "converted" from
    // "profile ignored". keepIccProfile() skips sharp's default sRGB conversion, so
    // we read what is actually in the file.
    const [r = -1, g = -1, b = -1] = await sharp(p3File).keepIccProfile().raw().toBuffer();
    expect(colourDistance({ r, g, b }, srgb)).toBeGreaterThan(10);

    const { derivatives } = await processImage(p3File);
    const webp = find(derivatives, 'webp', 480);

    expect(colourDistance(await pixelAt(webp.data, 240, 160), srgb)).toBeLessThanOrEqual(4);
    // The output is plain sRGB: no profile attached (browsers assume sRGB).
    expect((await sharp(webp.data).metadata()).hasProfile).toBe(false);
  });

  it('applies the EXIF rotation to the pixels and reports display dimensions', async () => {
    // A 1200x800 landscape, red left half / blue right half, tagged orientation 6
    // ("rotate 90° clockwise to display"): the camera held in portrait.
    const red = { r: 255, g: 0, b: 0 };
    const blue = { r: 0, g: 0, b: 255 };
    const input = await solid(1200, 800, red)
      .composite([
        {
          input: { create: { width: 600, height: 800, channels: 3, background: blue } },
          left: 600,
          top: 0,
        },
      ])
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();

    const result = await processImage(input);

    // Display size, not the stored 1200x800.
    expect(result).toMatchObject({ width: 800, height: 1200 });
    // 800 px wide -> only 480 fits.
    const webp = find(result.derivatives, 'webp', 480);
    const meta = await sharp(webp.data).metadata();
    expect(meta).toMatchObject({ width: 480, height: 720 });
    // No tag left to rotate it in the browser...
    expect(meta.orientation).toBeUndefined();
    // ...because the pixels themselves turned: rotating 90° clockwise brings the
    // left (red) half to the top and the right (blue) half to the bottom.
    expect(colourDistance(await pixelAt(webp.data, 240, 100), red)).toBeLessThanOrEqual(8);
    expect(colourDistance(await pixelAt(webp.data, 240, 620), blue)).toBeLessThanOrEqual(8);
  });

  it('produces a valid blurhash with more components along the long side', async () => {
    const landscape = await processImage(
      await solid(900, 600, { r: 30, g: 30, b: 30 }).jpeg().toBuffer(),
    );
    const portrait = await processImage(
      await solid(600, 900, { r: 30, g: 30, b: 30 }).jpeg().toBuffer(),
    );

    expect(isBlurhashValid(landscape.blurhash).result).toBe(true);
    expect(isBlurhashValid(portrait.blurhash).result).toBe(true);
    // The first character encodes the component counts: (x-1) + (y-1)*9 in base 83.
    // 4x3 -> 21 -> 'L'; 3x4 -> 29 -> 'T'.
    expect(landscape.blurhash[0]).toBe('L');
    expect(portrait.blurhash[0]).toBe('T');
  });
});

// Real camera files: the slow, local-only half.
const FIXTURES = join(homedir(), 'Pictures', 'luna-fixtures');

describe.skipIf(!existsSync(FIXTURES))('processImage (real fixtures)', () => {
  // SPEC budget: first-screen images < 400 KB. On a phone the hero is the 960 or
  // 1600 px file, so 1600 AVIF is the one that must fit.
  const BUDGET = 400 * 1024;

  it.each(['gps.jpg', 'p3.jpg', 'large-q100.jpg'])(
    '%s: 8 untagged sRGB files without metadata, 1600 AVIF under budget',
    async (name) => {
      const input = await readFile(join(FIXTURES, name));
      const start = performance.now();
      const result = await processImage(input);
      // Logged, not asserted: timing depends on the machine. Watch it for regressions.
      console.info(
        `${name}: ${(input.length / 1e6).toFixed(1)} MB in ${Math.round(performance.now() - start)} ms`,
      );

      expect(result.derivatives).toHaveLength(8);
      for (const d of result.derivatives) {
        const meta = await sharp(d.data).metadata();
        expect(meta.exif).toBeUndefined();
        // Not meta.space: sharp reports 'srgb' even for P3 numbers with a kept profile.
        // No profile attached = converted to sRGB (browsers assume sRGB when untagged).
        expect(meta.hasProfile).toBe(false);
      }
      expect(find(result.derivatives, 'avif', 1600).data.length).toBeLessThan(BUDGET);
      expect(isBlurhashValid(result.blurhash).result).toBe(true);

      if (name === 'gps.jpg') {
        // Tuileries Garden.
        expect(result.lat).toBeCloseTo(48.8636, 3);
        expect(result.lng).toBeCloseTo(2.3281, 3);
      }
    },
    // A 40 MP decode x 8 takes a few seconds; the default 5 s timeout is too tight.
    60_000,
  );
});
