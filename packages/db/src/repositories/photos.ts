// Photo repository. Every function takes a siteId, so tenant scoping lives here
// once instead of in every caller (CLAUDE.md rule).
import 'server-only';
// Drizzle SQL operators: eq(a, b) -> a = b, and(x, y) -> x AND y.
import { and, desc, eq, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { getDb } from '../client';
import { photos, photoVariants, type PhotoId, type SiteId } from '../schema';

// The id is generated here, not by Postgres, because originalKey (NOT NULL) contains it.
// Knowing both up front = one INSERT, and the row is never in a half-valid state.
// (A DB-generated id would need: insert with a placeholder, read the id back, UPDATE.)
export async function createPhoto(siteId: SiteId) {
  // Built into Node and browsers. UUID v4 = 122 random bits, collisions not a concern.
  // The `as` is the one place a plain string becomes a PhotoId: it was just created.
  const id = crypto.randomUUID() as PhotoId;
  // - sites/{siteId}/ prefix = the Phase B layout already: no key migration later,
  //   and one tenant's files can be listed or deleted by prefix.
  // - photo id, not the file name: no collisions (every camera has a DSC_0001.jpg)
  //   and no user-typed text in storage paths.
  const originalKey = `sites/${siteId}/originals/${id}.jpg`;
  // status defaults to 'uploading': the row exists before the file does, so an
  // abandoned upload is visible in the DB instead of being an orphan file in R2.
  // ponytail: no cleanup of rows stuck in 'uploading' yet; add with the processing job.
  await getDb().insert(photos).values({ id, siteId, originalKey });

  return { id, originalKey };
}

// Filters on siteId even though id is unique: a guessed or leaked id from another
// tenant returns nothing instead of their photo. Cheap: the primary key index finds
// the row by id, siteId is just checked on it.
export async function getPhoto(siteId: SiteId, id: PhotoId) {
  const [row] = await getDb()
    .select()
    .from(photos)
    .where(and(eq(photos.siteId, siteId), eq(photos.id, id)));

  return row;
}

// Scoped by siteId for the same reason as getPhoto. updatedAt refreshes by itself
// through $onUpdate in schema.ts.
export async function setPhotoStatus(
  siteId: SiteId,
  id: PhotoId,
  // $inferSelect = the TS type of a photos row; ['status'] gives the union
  // 'uploading' | 'processing' | 'ready' | 'failed', derived from the Postgres enum.
  // Add a value to photoStatusEnum and this type follows.
  status: (typeof photos.$inferSelect)['status'],
) {
  await getDb()
    .update(photos)
    .set({ status })
    .where(and(eq(photos.siteId, siteId), eq(photos.id, id)));
}

// What the image pipeline learned about a photo (dimensions after EXIF rotation).
type ProcessedPhoto = Pick<
  typeof photos.$inferInsert,
  'width' | 'height' | 'blurhash' | 'takenAt' | 'exif' | 'lat' | 'lng'
>;
type Variant = Pick<typeof photoVariants.$inferInsert, 'format' | 'width' | 'key' | 'bytes'>;

// Called once per pipeline run. One transaction, so a visitor never sees a 'ready'
// photo with missing variants, or variants of a photo still marked 'processing'.
// Delete-then-insert rather than upsert: a re-run (retry, new pipeline version) may
// produce fewer widths, and an upsert would leave the stale rows behind.
// ponytail: the old R2 objects of a re-run aren't deleted; purge them with the
// delete/replace flow (Step 3), which needs the same "list keys, delete" code.
export async function savePhotoDerivatives(
  siteId: SiteId,
  id: PhotoId,
  processed: ProcessedPhoto,
  variants: Variant[],
) {
  await getDb().transaction(async (tx) => {
    await tx
      .delete(photoVariants)
      .where(and(eq(photoVariants.siteId, siteId), eq(photoVariants.photoId, id)));
    // One multi-row INSERT for all 8 rows: one round trip instead of 8.
    await tx.insert(photoVariants).values(variants.map((v) => ({ ...v, siteId, photoId: id })));
    await tx
      .update(photos)
      .set({ ...processed, status: 'ready' })
      .where(and(eq(photos.siteId, siteId), eq(photos.id, id)));
  });
}

// The public photo page's read. Only 'ready' photos: an uploading, processing or
// failed one doesn't exist for visitors.
// Selects only what the page shows: originalKey, GPS and EXIF never enter the
// public render (or the cache entry built from it) by accident.
export async function getReadyPhoto(siteId: SiteId, id: PhotoId) {
  const [photo] = await getDb()
    .select({
      width: photos.width,
      height: photos.height,
      blurhash: photos.blurhash,
      title: photos.title,
      alt: photos.alt,
    })
    .from(photos)
    .where(and(eq(photos.siteId, siteId), eq(photos.id, id), eq(photos.status, 'ready')));

  if (!photo) {
    return undefined;
  }

  // Second round trip rather than a JOIN: a JOIN would repeat the photo columns on
  // all 8 variant rows. ponytail: fold into one query (json_agg or Drizzle relations)
  // when galleries load many photos at once.
  const variants = await getDb()
    .select({ format: photoVariants.format, width: photoVariants.width, key: photoVariants.key })
    .from(photoVariants)
    .where(and(eq(photoVariants.siteId, siteId), eq(photoVariants.photoId, id)))
    .orderBy(photoVariants.width);

  return { ...photo, variants };
}

// Join condition for a photo's admin thumbnail: the 480 px WebP, the smallest public
// file, and WebP decodes in every browser. Shared with the series repository.
export const thumbnailOf = (photoId: PgColumn): SQL | undefined =>
  and(
    eq(photoVariants.photoId, photoId),
    eq(photoVariants.format, 'webp'),
    eq(photoVariants.width, 480),
  );

// The admin's photo picker: every ready photo, newest upload first.
// ponytail: loads the whole library; paginate (keyset, SPEC learning track) when it
// gets long.
export async function listReadyPhotos(siteId: SiteId) {
  return getDb()
    .select({ id: photos.id, title: photos.title, thumbKey: photoVariants.key })
    .from(photos)
    .leftJoin(photoVariants, thumbnailOf(photos.id))
    .where(and(eq(photos.siteId, siteId), eq(photos.status, 'ready')))
    .orderBy(desc(photos.createdAt));
}
