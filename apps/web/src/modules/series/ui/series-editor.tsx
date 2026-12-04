// /admin/series/[id]: the series' settings, its ordered photos, and the photos that
// can be added. Server component; only the form and the sortable list are client.
import { seriesLayoutEnum } from '@luna/db/schema';
import { addPhoto, deleteSeries, updateSeries } from '@/modules/series/actions/series';
import { getSeriesEditor } from '@/modules/series/queries/admin-series';
import { SeriesForm } from '@/modules/series/ui/series-form';
import { SeriesPhotos } from '@/modules/series/ui/series-photos';

// `id` is a promise so the page can stay static and await it inside <Suspense>.
export async function SeriesEditor({ id }: { id: Promise<string> }) {
  const { series, photos, available } = await getSeriesEditor(await id);

  return (
    <>
      <h1>{series.title}</h1>
      <SeriesForm
        // bind() pre-fills the first argument; the result is still a server action
        // reference, so it can be passed to a client component.
        action={updateSeries.bind(null, series.id)}
        layouts={seriesLayoutEnum.enumValues}
        defaults={{ ...series, published: series.publishedAt !== null }}
        submitLabel="Save"
      />

      <h2>Photos</h2>
      <SeriesPhotos seriesId={series.id} photos={photos} />

      <h2>Add photos</h2>
      {available.length === 0 ? (
        <p>Every ready photo is already in this series.</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {available.map((p) => (
            <li key={p.id}>
              {/* A form per photo: works before any JS loads, no client component. */}
              <form action={addPhoto.bind(null, series.id, p.id)}>
                <button aria-label={`Add ${p.title ?? 'photo'}`}>
                  {p.thumb ? (
                    // oxlint-disable-next-line nextjs/no-img-element
                    <img
                      src={p.thumb}
                      alt=""
                      width={96}
                      height={64}
                      style={{ objectFit: 'cover' }}
                    />
                  ) : (
                    'processing'
                  )}
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}

      {/* <details> as a cheap confirmation step: delete needs two clicks. */}
      <details>
        <summary>Delete series</summary>
        <p>The photos stay in the library; only this series and its order go.</p>
        <form action={deleteSeries.bind(null, series.id)}>
          <button>Delete “{series.title}”</button>
        </form>
      </details>
    </>
  );
}
