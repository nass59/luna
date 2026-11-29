// The image pipeline as a pure function: original JPEG bytes in, derivatives and
// metadata out. No R2, no DB, no Trigger.dev, so the fixture-photo tests (next Step 2
// item) call it directly, and a Rust worker can replace it behind the same contract
// (SPEC ADR 10).
import { createHash } from 'node:crypto';
import { encode } from 'blurhash';
import sharp, { type Sharp } from 'sharp';
import { parseExif, type ParsedExif } from './exif';
import { FORMATS, PUBLIC_WIDTHS, type ImageFormat } from './index';

// SPEC: AVIF ~60–70, WebP ~80. AVIF reaches WebP's visual quality at a lower number.
const ENCODE = {
  avif: { quality: 65 },
  webp: { quality: 80 },
} as const satisfies Record<ImageFormat, object>;

export type Derivative = {
  format: ImageFormat;
  width: number;
  data: Buffer;
  // First 16 hex chars of SHA-256 (64 bits): goes into the R2 key, so a changed file
  // gets a new URL and the CDN never serves a stale one (SPEC: immutable caching).
  hash: string;
};

export type ProcessedImage = ParsedExif & {
  // Display dimensions, i.e. after EXIF rotation: a portrait shot stored sideways
  // reports width < height here.
  width: number;
  height: number;
  blurhash: string;
  derivatives: Derivative[];
};

// Only widths the original can fill: upscaling adds bytes, not detail. A photo
// narrower than 480 px still gets one derivative at its own width.
export function targetWidths(sourceWidth: number) {
  const widths = PUBLIC_WIDTHS.filter((w) => w <= sourceWidth);

  return widths.length > 0 ? widths : [sourceWidth];
}

// Blurhash: a ~30-character string the page decodes into a blurry placeholder.
// The DCT behind it costs O(w·h·cx·cy), so it runs on a 32 px thumbnail, never on
// the full image (SPEC learning track, A1).
// ponytail: the `blurhash` package for now; your own DCT replaces it behind this
// signature, with this output as the test oracle.
async function computeBlurhash(image: Sharp) {
  const { data, info } = await image
    .clone()
    .resize(32, 32, { fit: 'inside' })
    .ensureAlpha() // encode() expects RGBA
    .raw()
    .toBuffer({ resolveWithObject: true });
  // 4x3 components for landscape, 3x4 for portrait: more detail along the long side.
  const landscape = info.width >= info.height;

  return encode(
    new Uint8ClampedArray(data),
    info.width,
    info.height,
    landscape ? 4 : 3,
    landscape ? 3 : 4,
  );
}

export async function processImage(original: Buffer): Promise<ProcessedImage> {
  // rotate() with no angle = apply the EXIF orientation, then drop the tag. Every
  // clone below inherits it.
  // Needed because our outputs carry no metadata at all (that's how GPS is
  // stripped), so the "rotate 90°" tag is gone too: without turning the pixels
  // themselves, a portrait shot would show sideways in the browser.
  const image = sharp(original).rotate();
  const meta = await image.metadata();
  // autoOrient = the dimensions after rotation (width/height are the stored ones).
  const { width, height } = meta.autoOrient;

  const derivatives: Derivative[] = [];
  // Sequential on purpose: each pipeline decodes the full original (a 40 MP JPEG is
  // ~120 MB of pixels), so running all 8 at once could exceed the task's memory.
  // ponytail: 8 decodes per photo; JPEG shrink-on-load makes the small widths cheap.
  // If it's slow, decode once to a 2400 px raw buffer and resize from that.
  for (const w of targetWidths(width)) {
    const resized = image
      .clone()
      // Lanczos3 is sharp's default kernel; named so the choice is visible.
      .resize({ width: w, kernel: 'lanczos3' })
      // Downscaling softens edges; a light unsharp mask (small sigma) restores them
      // without halos.
      .sharpen({ sigma: 0.5 });

    for (const format of FORMATS) {
      // Sharp's default output: pixels converted to sRGB using the embedded ICC
      // profile (so Display P3 originals keep their look), and every metadata block
      // dropped: no EXIF, no GPS, no XMP in public files.
      const data = await resized.clone().toFormat(format, ENCODE[format]).toBuffer();
      const hash = createHash('sha256').update(data).digest('hex').slice(0, 16);
      derivatives.push({ format, width: w, data, hash });
    }
  }

  return {
    ...parseExif(meta.exif),
    width,
    height,
    blurhash: await computeBlurhash(image),
    derivatives,
  };
}
