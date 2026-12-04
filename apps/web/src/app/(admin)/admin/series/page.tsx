// /admin/series: every series, and a form to create one.
import { seriesLayoutEnum } from '@luna/db/schema';
import Link from 'next/link';
import { Suspense } from 'react';
import { createSeries } from '@/modules/series/actions/series';
import { SeriesForm } from '@/modules/series/ui/series-form';
import { SeriesList } from '@/modules/series/ui/series-list';

// Static shell (heading, form) at once; the list needs the session and the DB, so
// it streams in behind <Suspense> (see admin/page.tsx).
export default function AdminSeries() {
  return (
    <main>
      <p>
        <Link href="/admin">← Admin</Link>
      </p>
      <h1>Series</h1>
      <Suspense fallback={<p>Loading…</p>}>
        <SeriesList />
      </Suspense>
      <h2>New series</h2>
      <SeriesForm
        action={createSeries}
        layouts={seriesLayoutEnum.enumValues}
        submitLabel="Create"
      />
    </main>
  );
}
