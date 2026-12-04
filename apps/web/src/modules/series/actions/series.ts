// Server actions for series: create, edit, delete, and the photos in them.
// Like upload.ts: each export is a public POST endpoint, so every one starts with
// requireAdmin() and parses its input with Zod, bound arguments included (a client
// can send any value in their place).
'use server';

import {
  addPhotoToSeries,
  createSeries as insertSeries,
  deleteSeries as removeSeries,
  listSeriesOrder,
  removePhotoFromSeries,
  setRank,
  updateSeries as saveSeries,
} from '@luna/db/repositories/series';
import { seriesLayoutEnum, type PhotoId, type SeriesId } from '@luna/db/schema';
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireAdmin } from '@/modules/auth/server/require-admin';
import { keyBetween } from '@/modules/series/utils/fractional';

// What the form shows after a save: an error, or a confirmation.
export type FormState = { error?: string; saved?: boolean };

const seriesId = z.uuid().transform((id) => id as SeriesId);
const photoId = z.uuid().transform((id) => id as PhotoId);

const seriesForm = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  // Lowercase words joined by single hyphens: it becomes the URL /series/<slug>.
  slug: z
    .string()
    .trim()
    .max(100)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug: lowercase letters, digits and hyphens'),
  // An empty textarea is stored as NULL, not ''.
  description: z
    .string()
    .trim()
    .max(5000)
    .transform((d) => d || null),
  // The DB enum's values, so a new layout only needs adding in schema.ts.
  layout: z.enum(seriesLayoutEnum.enumValues),
  // An unchecked checkbox is absent from FormData; a checked one sends "on".
  published: z
    .literal('on')
    .optional()
    .transform((v) => v === 'on'),
});

// Returns the error message for the form, or the parsed fields.
function parseForm(formData: FormData) {
  const result = seriesForm.safeParse(Object.fromEntries(formData));

  return result.success
    ? { fields: result.data }
    : { error: result.error.issues.map((i) => i.message).join('. ') };
}

// (prevState, formData) is the useActionState signature; prevState is unused.
export async function createSeries(_: FormState, formData: FormData): Promise<FormState> {
  const { siteId } = await requireAdmin();
  const { fields, error } = parseForm(formData);

  if (!fields) {
    return { error };
  }

  const id = await insertSeries(siteId, fields);

  if (!id) {
    return { error: `The slug "${fields.slug}" is already used by another series` };
  }

  // Throws a redirect, so it's the last line: straight to the new series' editor.
  redirect(`/admin/series/${id}`);
}

// rawId is bound by the server page (updateSeries.bind(null, id)), still parsed:
// bound values travel through the client too.
export async function updateSeries(
  rawId: string,
  _: FormState,
  formData: FormData,
): Promise<FormState> {
  const { siteId } = await requireAdmin();
  const id = seriesId.parse(rawId);
  const { fields, error } = parseForm(formData);

  if (!fields) {
    return { error };
  }

  if (!(await saveSeries(siteId, id, fields))) {
    return { error: `The slug "${fields.slug}" is already used by another series` };
  }

  // Re-renders the current page on the client with fresh server data.
  // ponytail: no revalidateTag('series:<slug>') yet, no public series page caches
  // anything. Add it with /series/[slug] (old and new slug when the slug changes).
  refresh();

  return { saved: true };
}

export async function deleteSeries(rawId: string) {
  const { siteId } = await requireAdmin();
  await removeSeries(siteId, seriesId.parse(rawId));

  redirect('/admin/series');
}

// The key of a row from listSeriesOrder, or null (no bound) when there's no row.
// rank is nullable only for the expand step; migration 0003 backfilled every row,
// so a NULL here is a bug, not a bound.
function keyOf(row: { rank: string | null } | undefined) {
  if (row && row.rank === null) {
    throw new Error('series_photos row without a rank: run the migrations');
  }

  return row?.rank ?? null;
}

// Appends: the key after the current last one (O(log n) long, see fractional.ts).
// ponytail: reads the whole order to get the last key; a `max(rank)` query if a
// series ever gets big enough for that to matter.
export async function addPhoto(rawSeriesId: string, rawPhotoId: string) {
  const { siteId } = await requireAdmin();
  const id = seriesId.parse(rawSeriesId);
  const order = await listSeriesOrder(siteId, id);

  await addPhotoToSeries(
    siteId,
    id,
    photoId.parse(rawPhotoId),
    keyBetween(keyOf(order.at(-1)), null),
  );

  refresh();
}

export async function removePhoto(rawSeriesId: string, rawPhotoId: string) {
  const { siteId } = await requireAdmin();
  await removePhotoFromSeries(siteId, seriesId.parse(rawSeriesId), photoId.parse(rawPhotoId));

  refresh();
}

// Moves one photo to index `to`. The client sends the photo, not its old index: the
// server reads the current order itself, so a stale page can't corrupt the order.
export async function movePhoto(rawSeriesId: string, rawPhotoId: string, rawTo: number) {
  const { siteId } = await requireAdmin();
  const id = seriesId.parse(rawSeriesId);
  const photo = photoId.parse(rawPhotoId);
  const to = z.int().nonnegative().parse(rawTo);

  const order = await listSeriesOrder(siteId, id);
  const from = order.findIndex((r) => r.photoId === photo);
  // Unknown photo, or an index past the end (a stale page after a removal).
  if (from === -1 || to >= order.length) {
    throw new Error('Unknown photo or position');
  }

  if (from === to) {
    return;
  }

  // Take the photo out, then its new neighbours are the rows around index `to`.
  // One key between them, one row written: O(1) writes instead of O(n).
  const rest = order.filter((r) => r.photoId !== photo);
  await setRank(siteId, id, photo, keyBetween(keyOf(rest[to - 1]), keyOf(rest[to])));

  refresh();
}
