// Server actions for the upload flow (SPEC: upload and admin flows):
//   createUpload  -> photo row (status 'uploading') + presigned PUT URL
//   browser PUTs the file straight to R2 (the file never passes through Vercel)
//   confirmUpload -> verify the bytes, then status 'processing'
// 'use server' turns every export into a public POST endpoint. The client imports
// them like functions, but each call is an HTTP request anyone could forge, hence
// requireAdmin() + Zod at the top of each one.
'use server';

import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createPhoto, getPhoto, setPhotoStatus } from '@luna/db/repositories/photos';
import type { PhotoId } from '@luna/db/schema';
import { PIPELINE_VERSION } from '@luna/images';
// Type-only: the web app gets the payload type checked without bundling sharp.
import type { processPhoto } from '@luna/images/tasks';
import { tasks } from '@trigger.dev/sdk';
import { z } from 'zod';
import { requireAdmin } from '@/modules/auth/server/require-admin';
import { getR2 } from '@/modules/photos/server/r2';

// SPEC security: uploads limited to 200 MB. Also caps the Trigger.dev job's memory.
const MAX_BYTES = 200 * 1024 * 1024;

const uploadInput = z.object({
  // JPEG only (SPEC decision 6). z.literal: any other string fails.
  type: z.literal('image/jpeg'),
  // z.int(): rejects 1.5, NaN, Infinity. positive(): rejects empty files.
  size: z.int().positive().max(MAX_BYTES),
});

// Typed loosely on purpose: a server action is a public endpoint, Zod does the narrowing.
// (Typing it as 'image/jpeg' would only constrain our own client, not an attacker.)
export async function createUpload(input: { type: string; size: number }) {
  // Order matters: auth first (cheapest rejection, leaks nothing), then validation,
  // then the DB write. No row is created for an invalid or unauthorised request.
  const { siteId } = await requireAdmin();
  const { type, size } = uploadInput.parse(input);
  const { id, originalKey } = await createPhoto(siteId);
  const r2 = getR2();

  // Presigning is pure computation (HMAC-SHA256 with the secret key): no request to R2.
  // The URL carries the signature in its query string, so the browser can PUT to it
  // without ever seeing a key.
  // Content-Type and Content-Length are signed: the PUT must send exactly these,
  // or R2 answers 403. So the browser can't swap in a bigger file or another type.
  const url = await getSignedUrl(
    r2.client,
    new PutObjectCommand({
      Bucket: r2.originals,
      Key: originalKey,
      ContentType: type,
      ContentLength: size,
    }),
    // 15 min (SPEC security): long enough for a 200 MB upload on a slow line, short
    // enough that a leaked URL is soon useless. content-type isn't signed by default
    // (only content-length + host are), hence signableHeaders.
    { expiresIn: 15 * 60, signableHeaders: new Set(['content-type']) },
  );

  return { photoId: id, url };
}

// Every JPEG starts with FF D8 (Start Of Image) followed by FF (the next marker).
const JPEG_MAGIC = [0xff, 0xd8, 0xff];

// Called by the browser after its PUT succeeds. Trusts nothing from the client
// except the id: the file itself is re-read from R2.
export async function confirmUpload(rawId: string) {
  const { siteId } = await requireAdmin();
  // The brand cast is safe only after Zod proves it's a UUID.
  const id = z.uuid().parse(rawId) as PhotoId;
  const photo = await getPhoto(siteId, id);
  // Only 'uploading' photos can be confirmed: a second call (double click, replay)
  // can't re-trigger processing. Same message for "missing" and "wrong state", so
  // the endpoint doesn't reveal which ids exist.
  // ponytail: check-then-update isn't atomic; fine for one admin. If two confirms ever
  // race, make it `UPDATE ... WHERE status = 'uploading' RETURNING`.
  if (!photo || photo.status !== 'uploading') {
    throw new Error('Unknown photo');
  }

  // The signed Content-Type is only a claim (a PNG renamed .jpg sends image/jpeg).
  // Check the real first bytes. Range: 3 bytes, not the whole file (up to 200 MB):
  // O(1) transfer whatever the size. If the PUT never happened, GetObject throws
  // NoSuchKey and the action fails; the row stays 'uploading'.
  const r2 = getR2();
  const head = await r2.client.send(
    new GetObjectCommand({
      Bucket: r2.originals,
      Key: photo.originalKey,
      Range: 'bytes=0-2',
    }),
  );

  const bytes = (await head.Body?.transformToByteArray()) ?? new Uint8Array();

  // A missing byte reads as undefined (noUncheckedIndexedAccess) and fails the compare.
  if (!JPEG_MAGIC.every((b, i) => bytes[i] === b)) {
    // Not a JPEG: don't keep untrusted bytes in the originals bucket. The row stays as
    // 'failed' so the admin sees what happened.
    await r2.client.send(
      new DeleteObjectCommand({
        Bucket: r2.originals,
        Key: photo.originalKey,
      }),
    );

    await setPhotoStatus(siteId, id, 'failed');

    // `as const` keeps the literal type, so the client can switch on it.
    return { status: 'failed' as const };
  }

  // 'processing' before the trigger, not after: the job may finish and set 'ready'
  // before this line returns, and a later write would overwrite it.
  await setPhotoStatus(siteId, id, 'processing');

  try {
    // An HTTP call to Trigger.dev that only enqueues the run (~100 ms); the work
    // happens there. TRIGGER_SECRET_KEY is read from the env by the SDK.
    // The idempotency key makes a duplicate trigger (retry, replay) return the
    // existing run instead of processing the photo twice; the pipeline version in
    // it lets a new pipeline re-process the same photo.
    await tasks.trigger<typeof processPhoto>(
      'photo.uploaded',
      { siteId, photoId: id },
      { idempotencyKey: `${id}:v${PIPELINE_VERSION}` },
    );
  } catch (error) {
    // Trigger.dev unreachable: no job will ever pick this photo up, so don't leave
    // it looking like work in progress.
    await setPhotoStatus(siteId, id, 'failed');
    throw error;
  }

  return { status: 'processing' as const };
}
