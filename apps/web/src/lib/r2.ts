// The app's R2 client. R2 speaks the S3 API, so the official AWS SDK works unchanged.
// server-only: these keys can write to the originals bucket; they must never reach the browser.
import 'server-only';
import { S3Client } from '@aws-sdk/client-s3';
import { z } from 'zod';

// Built on first use, not at import: `next build` imports every route's modules, and
// a build must not need runtime secrets (Vercel previews have no R2 keys). A missing
// key still fails with a clear Zod error, not as a cryptic 403 from R2.
function createR2() {
  // Only the variables this code uses. The public bucket and Trigger.dev vars join the
  // schema when code reads them (processing job, /photo page).
  const env = z
    .object({
      R2_ACCESS_KEY_ID: z.string().min(1),
      R2_SECRET_ACCESS_KEY: z.string().min(1),
      // https://<account-id>.eu.r2.cloudflarestorage.com (the .eu = EU jurisdiction)
      R2_ENDPOINT: z.url(),
      R2_BUCKET_ORIGINALS: z.string().min(1),
    })
    .parse(process.env);

  const client = new S3Client({
    // R2 has no AWS regions; 'auto' is what it expects. The SDK needs some value to
    // compute the request signature.
    region: 'auto',
    endpoint: env.R2_ENDPOINT,
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    },
    // SDK v3 (since early 2025) adds CRC32 checksum params to requests and presigned URLs
    // by default. The browser can't compute them and R2 rejects the PUT, so only send
    // checksums when an operation requires them.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });

  return { client, originals: env.R2_BUCKET_ORIGINALS };
}

let r2: ReturnType<typeof createR2> | undefined;

// Created once per server process and reused: the client is stateless apart from
// config, and reuse keeps HTTPS connections warm.
export const getR2 = () => (r2 ??= createR2());
