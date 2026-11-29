// /admin/photos. Bare on purpose: this page exists to prove the pipeline, the real
// library (grid, filters, bulk edit) replaces it later (SPEC: routes).
// A Server Component (no 'use client'): it runs only on the server. Only <Uploader />
// ships JavaScript to the browser.
import { Suspense } from 'react';
import { requireAdmin } from '@/lib/admin';
import { Uploader } from './uploader';

export default function AdminPhotos() {
  return (
    <main>
      <h1>Upload</h1>
      {/* Disabled input: same size as the real one, so no layout shift when it streams in. */}
      <Suspense fallback={<input type="file" disabled />}>
        <GatedUploader />
      </Suspense>
    </main>
  );
}

// requireAdmin() queries the DB, so it lives under the Suspense boundary: the heading
// is the static shell, this part streams in. The actions still check on their own.
// ponytail: in production the shell (heading + disabled input) renders inside the 404.
// Step 3: gate the whole (admin) layout with the session check + `instant = false`.
async function GatedUploader() {
  await requireAdmin();

  return <Uploader />;
}
