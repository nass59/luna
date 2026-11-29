// The gate every admin page and server action calls first (CLAUDE.md rule).
// It returns the siteId too, so callers get "who may act" and "on which site" in one call.
import 'server-only';
import { getSiteIdBySlug } from '@luna/db/repositories';
import { notFound } from 'next/navigation';

// ponytail: dev-only gate until Better Auth lands (Step 3); then this checks the session.
export async function requireAdmin() {
  // `next build` and Vercel set NODE_ENV=production, so outside `next dev` the admin
  // doesn't exist. notFound() (404) rather than 403, so its existence isn't advertised.
  // notFound() throws, so nothing below runs; in a server action the call fails.
  if (process.env.NODE_ENV !== 'development') notFound();

  // Phase A has one site. Phase B: resolve it from the session's user instead.
  const siteId = await getSiteIdBySlug('luna');
  // A developer error, not a user one: say how to fix it.
  if (!siteId) throw new Error('No site "luna": run `bun run --cwd packages/db seed`');

  return { siteId };
}
