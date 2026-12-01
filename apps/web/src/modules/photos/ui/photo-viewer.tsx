// Full-screen "contain" display of one photo: the LCP element of the photo page.
import { notFound } from 'next/navigation';
import { getPublicPhoto } from '@/modules/photos/queries/public-photo';

// Takes the id as a promise so the page can stay synchronous: `params` is awaited
// here, inside the page's <Suspense>, and one static shell serves every id.
export async function PhotoViewer({ id }: { id: Promise<string> }) {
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
