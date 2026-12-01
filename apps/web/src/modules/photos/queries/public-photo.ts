// A ready photo, shaped for display: srcsets, fallback src and blurhash placeholder.
import 'server-only';
import { getReadyPhoto } from '@luna/db/repositories/photos';
import { getSiteIdBySlug } from '@luna/db/repositories/sites';
import type { PhotoId } from '@luna/db/schema';
import { cacheTag } from 'next/cache';
import { z } from 'zod';
import { blurhashToDataUrl } from '@/modules/photos/utils/blurhash';

// 'use cache': the result is stored and reused across requests, keyed by `id`.
// The tag lets a later revalidateTag('photo:<id>') drop exactly this entry.
// ponytail: nothing calls revalidateTag yet; the job runs on Trigger.dev, outside
// Next. Step 3: a small authenticated route the job calls when a photo turns ready.
// Until then a photo seen before it was ready shows 404 until the entry expires.
export async function getPublicPhoto(id: string) {
  'use cache';
  cacheTag(`photo:${id}`);

  // A malformed id never reaches Postgres (which would throw on a non-uuid anyway).
  if (!z.uuid().safeParse(id).success) {
    return null;
  }

  const siteId = await getSiteIdBySlug('luna');
  const photo = siteId && (await getReadyPhoto(siteId, id as PhotoId));
  if (!photo?.width || !photo.height) {
    return null;
  }

  // Public bucket base URL (r2.dev now, the Cloudflare CDN domain later). Not a
  // secret, but validated like every env boundary.
  const base = z.url().parse(process.env.R2_PUBLIC_URL);
  // "url 480w, url 960w, ...": the browser picks the smallest file that covers
  // the displayed width x device pixel ratio.
  const srcset = (format: 'avif' | 'webp') =>
    photo.variants
      .filter((v) => v.format === format)
      .map((v) => `${base}/${v.key} ${v.width}w`)
      .join(', ');
  const webp = photo.variants.filter((v) => v.format === 'webp');
  // Fallback src for browsers without srcset support: a mid-size WebP.
  const fallback = webp.find((v) => v.width === 960) ?? webp.at(-1);

  return {
    width: photo.width,
    height: photo.height,
    alt: photo.alt ?? photo.title ?? 'Untitled photograph',
    avif: srcset('avif'),
    webp: srcset('webp'),
    src: fallback ? `${base}/${fallback.key}` : '',
    placeholder: photo.blurhash
      ? blurhashToDataUrl(photo.blurhash, photo.width, photo.height)
      : undefined,
  };
}
