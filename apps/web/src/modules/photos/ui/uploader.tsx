// The browser half of the upload flow. 'use client' = this component and what it
// imports ship to the browser; the two actions are imported as references only (Next
// replaces them with small fetch stubs), so no server code or R2 key comes along.
'use client';

import { useState } from 'react';
import { confirmUpload, createUpload } from '@/modules/photos/actions/upload';

// One line in the list. status is a plain string: it shows 'queued' / 'uploading',
// the action's result ('processing' / 'failed') or an error message.
type Row = { name: string; progress: number; status: string };

// PUT the file to the presigned URL. XHR, not fetch: fetch has no upload progress
// events. Wrapped in a Promise so the caller can simply `await` it.
function put(url: string, file: File, onProgress: (p: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    // Must equal the signed Content-Type, or R2 answers 403. Content-Length is set
    // by the browser from the file, and must equal the signed size.
    xhr.setRequestHeader('Content-Type', file.type);
    // 0..1, which is what <progress> expects by default (max = 1).
    xhr.upload.onprogress = (e) => onProgress(e.loaded / e.total);
    // onload fires for any HTTP answer, 403 included: check the status ourselves.
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`R2 ${xhr.status}`)));
    // Network failure or CORS refusal (the browser hides which, on purpose).
    xhr.onerror = () => reject(new Error('Network error'));
    // A File is a Blob: the browser streams it from disk, never loaded whole in JS memory.
    xhr.send(file);
  });
}

export function Uploader() {
  const [rows, setRows] = useState<Row[]>([]);
  // Patch one row by index. Functional setState (r => ...) because many uploads update
  // concurrently: each update must start from the latest state, not a stale copy.
  // Copying the array is O(n) per progress event; fine for a few dozen files.
  const update = (i: number, patch: Partial<Row>) =>
    setRows((r) => r.map((row, j) => (j === i ? { ...row, ...patch } : row)));

  // The full flow for one file: ask for a URL, PUT, confirm. Errors are caught here
  // and shown on the row, so one bad file never stops the others.
  async function upload(file: File, i: number) {
    try {
      // file.type comes from the extension (fake.jpg -> image/jpeg); the server
      // checks the real bytes in confirmUpload.
      const { photoId, url } = await createUpload({ type: file.type, size: file.size });
      update(i, { status: 'uploading' });
      await put(url, file, (progress) => update(i, { progress }));
      const { status } = await confirmUpload(photoId);
      update(i, { status });
    } catch (e) {
      update(i, { status: e instanceof Error ? e.message : 'error' });
    }
  }

  function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])];
    // Append, don't replace: a second selection while the first batch is still
    // uploading must not shift the indexes the running uploads write to.
    const start = rows.length;
    setRows((r) => [...r, ...files.map((f) => ({ name: f.name, progress: 0, status: 'queued' }))]);
    // ponytail: naive "all at once". Learning track: replace with a bounded worker pool
    // (FIFO queue, c concurrent, backoff + jitter). Write that one yourself.
    // upload() never rejects (it catches), so Promise.all can't fail; `void` marks
    // the promise as deliberately not awaited.
    void Promise.all(files.map((f, i) => upload(f, start + i)));
  }

  return (
    <>
      {/* accept only filters the picker; the server is the real check. */}
      <input type="file" accept="image/jpeg" multiple onChange={onChange} />
      <ul>
        {/* Index key: rows are only ever appended, never reordered or removed, and
            two batches can contain the same file name. */}
        {rows.map((r, i) => (
          <li key={i}>
            {r.name} <progress value={r.progress} /> {r.status}
          </li>
        ))}
      </ul>
    </>
  );
}
