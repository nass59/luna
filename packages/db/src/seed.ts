// Creates the single Phase A site. Every table has a site_id, so no photo can be
// inserted before this row exists. Safe to re-run (dev branch now, production at Step 3).
// Run: bun run --cwd packages/db seed
//
// A plain Bun script, not app code: no 'server-only' (it throws outside Next) and no
// client.ts (that one is server-only and uses the pooled URL).
import { drizzle } from 'drizzle-orm/node-postgres';
import { env } from './env';
import { sites } from './schema';

// Direct (unpooled) URL, like migrations: admin scripts talk to Postgres itself,
// only the running app goes through the PgBouncer pooler.
// casing must match drizzle.config.ts, or Drizzle writes "customDomain" instead of
// custom_domain and Postgres rejects the column.
// Passing a URL (not a Pool) lets Drizzle create its own pool, reachable as db.$client.
const db = drizzle(env.DATABASE_URL_UNPOOLED, { casing: 'snake_case' });

// ON CONFLICT DO NOTHING: slug is UNIQUE, so a second run hits the conflict and
// inserts nothing instead of failing. That is what makes the script idempotent.
// Every other column takes its schema default (id, theme 'auto', settings {}, timestamps).
await db.insert(sites).values({ slug: 'luna' }).onConflictDoNothing();
// Close the pool, or its open connections keep the process alive and the script hangs.
await db.$client.end();

console.log('site "luna" ready');
