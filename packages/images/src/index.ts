// Public derivative widths (SPEC: image pipeline). 3200 is private, client galleries only.
export const PUBLIC_WIDTHS = [480, 960, 1600, 2400] as const;
export const PRIVATE_WIDTH = 3200;
export const FORMATS = ['avif', 'webp'] as const;

export type ImageFormat = (typeof FORMATS)[number];

// Bump when the output changes (widths, quality, sharpening). It's part of the
// Trigger.dev idempotency key, so a new version re-processes photos that the
// old version already did. Here, not in pipeline.ts, so the web app can import it
// without pulling in sharp.
export const PIPELINE_VERSION = 1;
