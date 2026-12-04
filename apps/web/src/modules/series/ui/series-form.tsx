// One form for creating and editing a series. Client component only for
// useActionState: it shows the action's error (slug taken, invalid input) without
// losing what was typed. The fields themselves are plain HTML.
'use client';

import { useActionState } from 'react';
import type { FormState } from '@/modules/series/actions/series';

type Props = {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  // Passed in by the server page (from the DB enum): importing @luna/db/schema here
  // would ship Drizzle to the browser.
  layouts: readonly string[];
  defaults?: {
    title: string;
    slug: string;
    description: string | null;
    layout: string;
    published: boolean;
  };
  submitLabel: string;
};

export function SeriesForm({ action, layouts, defaults, submitLabel }: Props) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction}>
      <p>
        <label>
          Title <input name="title" required maxLength={200} defaultValue={defaults?.title} />
        </label>
      </p>
      <p>
        {/* Same rule as the Zod regex, so the browser catches it before a round trip. */}
        <label>
          Slug{' '}
          <input
            name="slug"
            required
            maxLength={100}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            defaultValue={defaults?.slug}
          />
        </label>
      </p>
      <p>
        <label>
          Description{' '}
          <textarea
            name="description"
            maxLength={5000}
            defaultValue={defaults?.description ?? ''}
          />
        </label>
      </p>
      <p>
        <label>
          Layout{' '}
          <select name="layout" defaultValue={defaults?.layout ?? 'masonry'}>
            {layouts.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
      </p>
      <p>
        <label>
          <input type="checkbox" name="published" defaultChecked={defaults?.published} /> Published
        </label>
      </p>
      <button disabled={pending}>{pending ? 'Saving…' : submitLabel}</button>
      {/* <output> is a live region (role="status"): screen readers announce the message when it appears. */}
      <output>{state.error ?? (state.saved ? 'Saved' : '')}</output>
    </form>
  );
}
