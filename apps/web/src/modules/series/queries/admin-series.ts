// Reads for the series admin pages. Not cached ('use cache'): admin pages must show
// the latest write, and they depend on the session anyway.
import 'server-only';
import { listReadyPhotos } from '@luna/db/repositories/photos';
import { getSeries, listSeries, listSeriesPhotos } from '@luna/db/repositories/series';
import type { SeriesId } from '@luna/db/schema';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireAdmin } from '@/modules/auth/server/require-admin';
import { publicUrl } from '@/modules/photos/server/public-url';

export async function getSeriesList() {
  const { siteId } = await requireAdmin();

  return listSeries(siteId);
}

// One series, its ordered photos, and the ready photos not in it yet (the picker).
export async function getSeriesEditor(rawId: string) {
  const { siteId } = await requireAdmin();
  // A malformed id is a 404, not a Postgres error.
  if (!z.uuid().safeParse(rawId).success) {
    notFound();
  }

  const id = rawId as SeriesId;
  // The three reads are independent: run them in parallel, one round trip of latency.
  const [row, inSeries, library] = await Promise.all([
    getSeries(siteId, id),
    listSeriesPhotos(siteId, id),
    listReadyPhotos(siteId),
  ]);

  if (!row) {
    notFound();
  }

  // Thumbnail keys become URLs here, so the UI never touches env or storage.
  const withThumb = <P extends { thumbKey: string | null }>({ thumbKey, ...photo }: P) => ({
    ...photo,
    thumb: thumbKey ? publicUrl(thumbKey) : null,
  });
  // Set lookup: O(1) per photo instead of scanning the series list each time.
  const taken = new Set(inSeries.map((p) => p.id));

  return {
    series: row,
    photos: inSeries.map(withThumb),
    available: library.filter((p) => !taken.has(p.id)).map(withThumb),
  };
}
