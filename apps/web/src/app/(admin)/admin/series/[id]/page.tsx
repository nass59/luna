// /admin/series/[id]: edit one series and order its photos.
import Link from 'next/link';
import { Suspense } from 'react';
import { SeriesEditor } from '@/modules/series/ui/series-editor';

// Typed by hand, as in photo/[id]/page.tsx (generated PageProps don't exist in CI).
type Props = { params: Promise<{ id: string }> };

// params is awaited inside <Suspense>, so the back link paints before the data.
export default function AdminSeriesEdit({ params }: Props) {
  return (
    <main>
      <p>
        <Link href="/admin/series">← All series</Link>
      </p>
      <Suspense fallback={<p>Loading…</p>}>
        <SeriesEditor id={params.then((p) => p.id)} />
      </Suspense>
    </main>
  );
}
