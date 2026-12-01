// The `photo.uploaded` job (SPEC: image pipeline): original from the private bucket ->
// processImage -> derivatives to the public bucket -> photo row 'ready'.
// Runs on Trigger.dev, not Vercel: a 40 MP decode needs ~1 GB and several seconds,
// past what a serverless function should spend on a request.
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getPhoto, savePhotoDerivatives, setPhotoStatus } from '@luna/db/repositories/photos';
import type { PhotoId, SiteId } from '@luna/db/schema';
import { AbortTaskRunError, logger, schemaTask } from '@trigger.dev/sdk';
import { z } from 'zod';
import { processImage } from '../pipeline';

// Built on first use, like the web app's clients: the CLI imports this file while
// indexing tasks, where runtime secrets may be absent.
// Same R2 keys as the web app for now. ponytail: SPEC wants keys scoped per bucket;
// give the job its own token (read originals, write public) at the Step 3 deploy.
function createR2() {
  const env = z
    .object({
      R2_ACCESS_KEY_ID: z.string().min(1),
      R2_SECRET_ACCESS_KEY: z.string().min(1),
      R2_ENDPOINT: z.url(),
      R2_BUCKET_ORIGINALS: z.string().min(1),
      R2_BUCKET_PUBLIC: z.string().min(1),
    })
    .parse(process.env);
  const client = new S3Client({
    region: 'auto',
    endpoint: env.R2_ENDPOINT,
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    },
  });

  return { client, originals: env.R2_BUCKET_ORIGINALS, public: env.R2_BUCKET_PUBLIC };
}

let r2: ReturnType<typeof createR2> | undefined;
const getR2 = () => (r2 ??= createR2());

// Zod on the payload: schemaTask parses it before run(), so a malformed trigger
// fails at the boundary instead of half-way through the job.
const payload = z.object({
  // The brand casts are safe only after Zod proves they're UUIDs.
  siteId: z.uuid().transform((id) => id as SiteId),
  photoId: z.uuid().transform((id) => id as PhotoId),
});

export const processPhoto = schemaTask({
  id: 'photo.uploaded',
  schema: payload,
  // medium-1x = 1 vCPU, 2 GB. A local run on the 26 MB fixture peaked near 1 GB;
  // small-2x (1 GB) would sit at its limit. Revisit with the 150 MB fixture.
  machine: 'medium-1x',
  // Network blips (R2, Neon) are worth a retry; a deterministic failure (corrupt
  // JPEG) fails 3 times the same way, then onFailure marks the photo.
  retry: { maxAttempts: 3 },
  run: async ({ siteId, photoId }) => {
    const photo = await getPhoto(siteId, photoId);
    // AbortTaskRunError = fail now, no retries: a missing row won't appear on attempt 2.
    if (!photo) {
      throw new AbortTaskRunError(`Photo ${photoId} not found`);
    }

    const { client, originals, public: publicBucket } = getR2();

    const object = await client.send(
      new GetObjectCommand({ Bucket: originals, Key: photo.originalKey }),
    );

    // ponytail: whole original in memory (<= 200 MB, the upload cap). Streaming into
    // sharp would need one decode per derivative to re-read the stream.
    const original = Buffer.from((await object.Body?.transformToByteArray()) ?? []);

    const { derivatives, ...processed } = await processImage(original);
    logger.info('Processed', { photoId, derivatives: derivatives.length });

    // Upload first, DB second: if an upload fails the photo stays 'processing' and
    // the retry starts over. The reverse order could mark it 'ready' with missing files.
    const variants = [];
    for (const d of derivatives) {
      // Content-hashed key: same bytes -> same key, so a retry overwrites identical
      // objects (idempotent), and a changed file gets a new URL.
      const key = `sites/${siteId}/photos/${photoId}/${d.width}-${d.hash}.${d.format}`;
      await client.send(
        new PutObjectCommand({
          Bucket: publicBucket,
          Key: key,
          Body: d.data,
          ContentType: `image/${d.format}`,
          // The key changes whenever the content does, so browsers and the CDN may
          // keep it for a year without revalidating (SPEC: immutable caching).
          CacheControl: 'public, max-age=31536000, immutable',
        }),
      );
      variants.push({ format: d.format, width: d.width, key, bytes: d.data.length });
    }

    await savePhotoDerivatives(siteId, photoId, processed, variants);

    return { variants: variants.length };
  },
  // Runs once, after the last retry: the admin sees 'failed' instead of a photo stuck
  // in 'processing' forever.
  onFailure: async ({ payload: { siteId, photoId } }) => {
    await setPhotoStatus(siteId, photoId, 'failed');
  },
});
