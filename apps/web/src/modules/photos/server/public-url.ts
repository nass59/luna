// URL of a derivative in the public bucket (r2.dev now, the Cloudflare CDN domain
// later). Not a secret, but validated like every env boundary.
import 'server-only';
import { z } from 'zod';

export const publicUrl = (key: string) => `${z.url().parse(process.env.R2_PUBLIC_URL)}/${key}`;
