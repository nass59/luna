// The list of series on /admin/series. Server component: reads the DB, ships no JS.
import Link from 'next/link';
import { getSeriesList } from '@/modules/series/queries/admin-series';

export async function SeriesList() {
  const rows = await getSeriesList();

  if (rows.length === 0) {
    return <p>No series yet.</p>;
  }

  return (
    <ul>
      {rows.map((s) => (
        <li key={s.id}>
          <Link href={`/admin/series/${s.id}`}>{s.title}</Link> · {s.photoCount} photos · {s.layout}{' '}
          · {s.publishedAt ? 'published' : 'draft'}
        </li>
      ))}
    </ul>
  );
}
