// Dev only: deletes every photo row and every original in the dev bucket, so test
// uploads don't pile up. Sites stay (no re-seed needed).
// Run: bun run --cwd packages/db reset-photos
//
// A plain Bun script like seed.ts: direct DB URL, no 'server-only', no client.ts.
// R2 vars come from apps/web/.env.local (see the script in package.json).
import { DeleteObjectsCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { drizzle } from 'drizzle-orm/node-postgres';
import { z } from 'zod';
import { env as dbEnv } from './env';
import { photos } from './schema';

const env = z
  .object({
    R2_ACCESS_KEY_ID: z.string().min(1),
    R2_SECRET_ACCESS_KEY: z.string().min(1),
    R2_ENDPOINT: z.url(),
    // Safety net: refuse to wipe anything but a -dev bucket. The DB URL comes from
    // packages/db/.env.local, which points at the Neon dev branch.
    R2_BUCKET_ORIGINALS: z.string().endsWith('-dev', 'reset-photos only runs on a -dev bucket'),
  })
  .parse(process.env);

const r2 = new S3Client({
  region: 'auto',
  endpoint: env.R2_ENDPOINT,
  credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
});

// R2 first, then the DB: if R2 fails halfway, the rows still exist and a re-run
// finishes the job. The other order could leave orphan files no row points to.
// List by prefix rather than by the DB's originalKey values, so files whose row was
// already deleted (by hand, or a crash) are cleaned up too.
let deletedObjects = 0;
let token: string | undefined;
do {
  // ListObjectsV2 returns at most 1000 keys per page; ContinuationToken fetches the next.
  const page = await r2.send(
    new ListObjectsV2Command({
      Bucket: env.R2_BUCKET_ORIGINALS,
      Prefix: 'sites/',
      ContinuationToken: token,
    }),
  );
  const keys = (page.Contents ?? []).flatMap((o) => (o.Key ? [{ Key: o.Key }] : []));
  // DeleteObjects takes up to 1000 keys: one request per page instead of one per file.
  if (keys.length > 0) {
    await r2.send(
      new DeleteObjectsCommand({ Bucket: env.R2_BUCKET_ORIGINALS, Delete: { Objects: keys } }),
    );
    deletedObjects += keys.length;
  }
  token = page.NextContinuationToken;
} while (token);

const db = drizzle(dbEnv.DATABASE_URL_UNPOOLED, { casing: 'snake_case' });
// No WHERE: dev only, every site. photo_variants and series_photos rows go too
// (ON DELETE CASCADE); series.cover_photo_id is set to NULL.
const deletedRows = await db.delete(photos).returning({ id: photos.id });
await db.$client.end();

console.log(`deleted ${deletedRows.length} photo rows and ${deletedObjects} R2 objects`);
