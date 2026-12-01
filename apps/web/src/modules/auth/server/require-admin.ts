// The gate every admin page and server action calls first (CLAUDE.md rule).
// It returns the siteId too, so callers get "who may act" and "on which site" in one call.
import 'server-only';
import { getSiteIdBySlug } from '@luna/db/repositories/sites';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAuth } from './auth';

export async function requireAdmin() {
  // Reads the session cookie and looks the session up in Postgres (expired or
  // revoked = null). Sign-up is closed after the first user, so any valid session
  // is the admin. Phase B: requireMember(siteId, role) checks the members table.
  // headers() first: at build time it marks the route as request-time and prerendering
  // stops here. `getAuth().api.getSession({ headers: await headers() })` would build
  // the auth instance first (arguments run after the callee) and fail without secrets.
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  // redirect() throws, so nothing below runs. In a server action the call fails.
  if (!session) {
    redirect('/login');
  }

  // Phase A has one site. Phase B: resolve it from the session's user instead.
  const siteId = await getSiteIdBySlug('luna');
  // A developer error, not a user one: say how to fix it.
  if (!siteId) {
    throw new Error('No site "luna": run `bun run --cwd packages/db seed`');
  }

  return { siteId, user: session.user };
}
