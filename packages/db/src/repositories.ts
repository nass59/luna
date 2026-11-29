// The app's only way into the database. Every function takes a siteId, so tenant
// scoping lives here once instead of in every caller (CLAUDE.md rule).
// Plain functions, no repository class: add new ones as features need them.
import 'server-only';
// Drizzle SQL operators: eq(a, b) -> a = b, and(x, y) -> x AND y.
import { and, eq } from 'drizzle-orm';
import { getDb } from './client';
import { photos, sites, type PhotoId, type SiteId } from './schema';

// slug is UNIQUE, so Postgres has a B-tree index on it: O(log n) lookup, no table scan.
// Phase A: always 'luna'. Phase B: the slug comes from the request's domain.
export async function getSiteIdBySlug(slug: string): Promise<SiteId | undefined> {
  // Select only id: no need to load the settings jsonb.
  const [row] = await getDb().select({ id: sites.id }).from(sites).where(eq(sites.slug, slug));

  // noUncheckedIndexedAccess types `row` as possibly undefined (no site found).
  return row?.id;
}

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
