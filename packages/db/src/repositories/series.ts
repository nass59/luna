// Series repository: the series rows and their ordered photos (series_photos).
// Same rules as photos.ts: every function takes a siteId and filters on it.
import 'server-only';
import { and, asc, count, desc, eq, sql } from 'drizzle-orm';
import { getDb } from '../client';
import {
  photos,
  photoVariants,
  series,
  seriesPhotos,
  type PhotoId,
  type SeriesId,
  type SiteId,
} from '../schema';
import { thumbnailOf } from './photos';

type SeriesFields = Pick<
  typeof series.$inferInsert,
  'title' | 'slug' | 'description' | 'layout'
> & {
  published: boolean;
};

// Postgres error 23505 = unique_violation (here: the (site_id, slug) index).
// Drizzle wraps the pg error, so the code sits on `cause`.
function isSlugTaken(error: unknown) {
  const cause = error instanceof Error ? error.cause : undefined;

  return (cause as { code?: string } | undefined)?.code === '23505';
}

// publishedAt keeps its first value: re-saving a published series doesn't bump its
// date (the date orders series on the site). NULL = draft.
const publishedAt = (published: boolean) => {
  return published ? sql`coalesce(${series.publishedAt}, now())` : null;
};

// Returns undefined when the slug is taken: the one error the admin can fix
// themselves, so the action shows it instead of crashing.
export async function createSeries(siteId: SiteId, fields: SeriesFields) {
  const { published, ...rest } = fields;

  try {
    const [row] = await getDb()
      .insert(series)
      // On INSERT there is no old value, so coalesce(...) would read NULL anyway.
      .values({ ...rest, siteId, publishedAt: published ? new Date() : null })
      .returning({ id: series.id });

    return row?.id;
  } catch (error) {
    if (isSlugTaken(error)) {
      return undefined;
    }

    throw error;
  }
}

// false = slug taken (same reason as createSeries).
export async function updateSeries(siteId: SiteId, id: SeriesId, fields: SeriesFields) {
  const { published, ...rest } = fields;

  try {
    await getDb()
      .update(series)
      .set({ ...rest, publishedAt: publishedAt(published) })
      .where(and(eq(series.siteId, siteId), eq(series.id, id)));

    return true;
  } catch (error) {
    if (isSlugTaken(error)) {
      return false;
    }

    throw error;
  }
}

// ON DELETE CASCADE removes its series_photos rows; the photos themselves stay.
export async function deleteSeries(siteId: SiteId, id: SeriesId) {
  await getDb()
    .delete(series)
    .where(and(eq(series.siteId, siteId), eq(series.id, id)));
}

// The admin list, newest first, with each series' photo count.
// LEFT JOIN + GROUP BY: one query for all series instead of one COUNT per series.
export async function listSeries(siteId: SiteId) {
  return getDb()
    .select({
      id: series.id,
      title: series.title,
      slug: series.slug,
      layout: series.layout,
      publishedAt: series.publishedAt,
      photoCount: count(seriesPhotos.photoId),
    })
    .from(series)
    .leftJoin(seriesPhotos, eq(seriesPhotos.seriesId, series.id))
    .where(eq(series.siteId, siteId))
    .groupBy(series.id)
    .orderBy(desc(series.createdAt));
}

export async function getSeries(siteId: SiteId, id: SeriesId) {
  const [row] = await getDb()
    .select()
    .from(series)
    .where(and(eq(series.siteId, siteId), eq(series.id, id)));

  return row;
}

// The series' photos in order, with their thumbnail key (null until processed).
// rank is unique per series (schema.ts), so the order is total; COLLATE "C" on the
// column makes Postgres sort keys the way keyBetween builds them.
export async function listSeriesPhotos(siteId: SiteId, seriesId: SeriesId) {
  return getDb()
    .select({ id: photos.id, title: photos.title, thumbKey: photoVariants.key })
    .from(seriesPhotos)
    .innerJoin(photos, eq(photos.id, seriesPhotos.photoId))
    .leftJoin(photoVariants, thumbnailOf(photos.id))
    .where(and(eq(seriesPhotos.siteId, siteId), eq(seriesPhotos.seriesId, seriesId)))
    .orderBy(asc(seriesPhotos.rank));
}

// The photo ids and keys of a series, in order: what the actions pick neighbours
// from. Keys are computed in the app (keyBetween lives in apps/web, and a
// repository only stores), then written with addPhotoToSeries / setRank.
export async function listSeriesOrder(siteId: SiteId, seriesId: SeriesId) {
  return getDb()
    .select({ photoId: seriesPhotos.photoId, rank: seriesPhotos.rank })
    .from(seriesPhotos)
    .where(and(eq(seriesPhotos.siteId, siteId), eq(seriesPhotos.seriesId, seriesId)))
    .orderBy(asc(seriesPhotos.rank));
}

// Inserts the photo with the key the caller computed (normally after the last).
// Both rows are checked against siteId first: the foreign keys only prove they
// exist, not that they belong to this site.
// Already in the series = primary key conflict = nothing to do. Only that conflict:
// a rank collision (two adds racing to the same next key) hits the unique index and
// throws, instead of silently dropping the photo.
export async function addPhotoToSeries(
  siteId: SiteId,
  seriesId: SeriesId,
  photoId: PhotoId,
  rank: string,
) {
  await getDb().transaction(async (tx) => {
    const [owned] = await tx
      .select({ id: series.id })
      .from(series)
      .innerJoin(photos, and(eq(photos.id, photoId), eq(photos.siteId, siteId)))
      .where(and(eq(series.id, seriesId), eq(series.siteId, siteId)));

    if (!owned) {
      throw new Error('Unknown series or photo');
    }

    await tx
      .insert(seriesPhotos)
      .values({ siteId, seriesId, photoId, rank })
      .onConflictDoNothing({ target: [seriesPhotos.seriesId, seriesPhotos.photoId] });
  });
}

// One DELETE. The naive version also shifted every later position down (O(n) rows);
// with keys a gap is harmless: the neighbours still sort the same way.
export async function removePhotoFromSeries(siteId: SiteId, seriesId: SeriesId, photoId: PhotoId) {
  await getDb()
    .delete(seriesPhotos)
    .where(
      and(
        eq(seriesPhotos.siteId, siteId),
        eq(seriesPhotos.seriesId, seriesId),
        eq(seriesPhotos.photoId, photoId),
      ),
    );
}

// A move: one UPDATE of one row, whatever the series size. The naive version wrote
// up to n rows in n round trips (setPositions, removed with this change).
export async function setRank(siteId: SiteId, seriesId: SeriesId, photoId: PhotoId, rank: string) {
  await getDb()
    .update(seriesPhotos)
    .set({ rank })
    .where(
      and(
        eq(seriesPhotos.siteId, siteId),
        eq(seriesPhotos.seriesId, seriesId),
        eq(seriesPhotos.photoId, photoId),
      ),
    );
}
