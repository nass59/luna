// /admin/photos. Bare on purpose: this page exists to prove the pipeline, the real
// library (grid, filters, bulk edit) replaces it later (SPEC: routes).
// A Server Component (no 'use client'): it runs only on the server. Only <Uploader />
// ships JavaScript to the browser.
// No requireAdmin() here: the (admin) layout gates the page, and the page shows no
// private data; createUpload/confirmUpload check the session on every call.
import { Uploader } from '@/modules/photos/ui/uploader';

export default function AdminPhotos() {
  return (
    <main>
      <h1>Upload</h1>
      <Uploader />
    </main>
  );
}
