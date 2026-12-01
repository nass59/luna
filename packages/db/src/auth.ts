// What Better Auth needs from the database, kept in this package so the app still
// never touches Drizzle or the connection (CLAUDE.md rule). Auth tables have no
// site_id (people aren't owned by a site), so these helpers don't take one.
import 'server-only';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { sql } from 'drizzle-orm';
import { getDb } from './client';
import {
  accounts,
  passkeys,
  rateLimits,
  sessions,
  twoFactors,
  users,
  verifications,
} from './schema';

// A function, like getDb: building the adapter opens the pool, and `next build`
// must not need DATABASE_URL.
export const authDatabase = () =>
  drizzleAdapter(getDb(), {
    provider: 'pg',
    // Better Auth's models are singular (user, session); our tables are plural.
    usePlural: true,
    schema: { users, sessions, accounts, verifications, passkeys, twoFactors, rateLimits },
  });

// Used to close sign-up once the admin exists. `select 1 ... limit 1`, not count(*):
// stops at the first row.
export async function hasAnyUser() {
  const rows = await getDb().execute(sql`select 1 from ${users} limit 1`);

  return rows.rows.length > 0;
}
