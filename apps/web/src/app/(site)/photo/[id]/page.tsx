// /photo/[id]: throwaway page (SPEC Step 2) that proves the display half of the
// pipeline: srcset + sizes, a blurhash placeholder, no layout shift, and an LCP we
// can measure. The real photo page (EXIF panel, map, prev/next) replaces it later.
import { Suspense } from 'react';
import { PhotoViewer } from '@/modules/photos/ui/photo-viewer';

// Cache Components needs at least one param to validate the route at build time.
// A placeholder instead of real ids: the build would otherwise need DB secrets, and
// Vercel previews have none. Not a UUID on purpose, so getPublicPhoto rejects it
// before any query (the all-zeros "nil" UUID passes z.uuid() and would hit the DB).
// Every real id is rendered on its first visit, then served from the cache (ISR).
export function generateStaticParams() {
  return [{ id: 'placeholder' }];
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
        <PhotoViewer id={params.then((p) => p.id)} />
      </Suspense>
    </main>
  );
}
