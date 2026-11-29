// /photo/[id]: throwaway page (SPEC Step 2) that proves the display half of the
// pipeline: srcset + sizes, a blurhash placeholder, no layout shift, and an LCP we
// can measure. The real photo page (EXIF panel, map, prev/next) replaces it later.
import { getReadyPhoto, getSiteIdBySlug } from '@luna/db/repositories';
import type { PhotoId } from '@luna/db/schema';
import { cacheTag } from 'next/cache';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { z } from 'zod';
import { blurhashToDataUrl } from '@/lib/blurhash';

// Cache Components needs at least one param to validate the route at build time.
// A placeholder instead of real ids: the build would otherwise need DB secrets, and
// Vercel previews have none. Not a UUID on purpose, so getPublicPhoto rejects it
// before any query (the all-zeros "nil" UUID passes z.uuid() and would hit the DB).
// Every real id is rendered on its first visit, then served from the cache (ISR).
export function generateStaticParams() {
  return [{ id: 'placeholder' }];
}

// 'use cache': the result is stored and reused across requests, keyed by `id`.
// The tag lets a later revalidateTag('photo:<id>') drop exactly this entry.
// ponytail: nothing calls revalidateTag yet; the job runs on Trigger.dev, outside
// Next. Step 3: a small authenticated route the job calls when a photo turns ready.
// Until then a photo seen before it was ready shows 404 until the entry expires.
async function getPublicPhoto(id: string) {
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

// Typed by hand rather than with Next's generated PageProps: those types only exist
// after `next dev`/`next build`, and CI runs `vp check` without either.
type Props = { params: Promise<{ id: string }> };

// Synchronous page: <main> is the static shell and paints at once; the photo streams
// in. `params` is awaited inside the Suspense boundary so one shell serves every id
// (Partial Prefetching), and each id's full render is cached after its first visit.
export default function PhotoPage({ params }: Props) {
  return (
    <main
      style={{
        display: 'grid',
        placeItems: 'center',
        minHeight: '100dvh',
        margin: 0,
        background: '#111',
      }}
    >
      <Suspense>
        <Photo id={params.then((p) => p.id)} />
      </Suspense>
    </main>
  );
}

async function Photo({ id }: { id: Promise<string> }) {
  const photo = await getPublicPhoto(await id);
  if (!photo) {
    notFound();
  }

  const ratio = photo.width / photo.height;
  // Displayed width of a full-screen "contain" fit: the full viewport width, unless
  // the photo is taller than the screen, then height-limited (ratio x 100vh). Same
  // formula in `sizes` and in the CSS width, so the browser picks the file for the
  // size it will actually draw. vh in `sizes` (dvh isn't supported there).
  const displayed = `min(100vw, ${(ratio * 100).toFixed(2)}vh)`;

  return (
    // <picture>: AVIF first (~10-20% smaller), WebP for browsers without AVIF.
    // Plain <img>, not next/image: the files are already resized and encoded by our
    // pipeline; Next's optimizer would encode them a second time.
    <picture>
      <source type="image/avif" srcSet={photo.avif} sizes={displayed} />
      <img
        src={photo.src}
        srcSet={photo.webp}
        sizes={displayed}
        alt={photo.alt}
        // Intrinsic size + explicit aspect-ratio: the box is reserved before a single
        // byte of the image arrives, so nothing moves when it does (CLS 0).
        width={photo.width}
        height={photo.height}
        // The LCP element: fetch it before everything else, never lazily.
        fetchPriority="high"
        style={{
          display: 'block',
          width: `min(100vw, ${(ratio * 100).toFixed(2)}dvh)`,
          height: 'auto',
          aspectRatio: `${photo.width} / ${photo.height}`,
          // The blurhash sits behind the photo and shows until the photo paints over
          // it. No fade: fading the LCP image in would delay LCP for a visual effect.
          backgroundImage: photo.placeholder ? `url(${photo.placeholder})` : undefined,
          backgroundSize: '100% 100%',
        }}
      />
    </picture>
  );
}
