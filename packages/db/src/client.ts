// The only place the app opens a database connection. Not listed in package.json
// `exports`, so the app can't import it: all access goes through repositories/<domain>.ts.
// server-only: the build fails if this file ever lands in a browser bundle.
import 'server-only';
// pg = the driver (Postgres protocol over TCP). Drizzle builds the SQL and types
// the rows on top of it; the node-postgres adapter connects the two (SPEC decision 12).
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { z } from 'zod';
import * as schema from './schema';

// Built on first use, not at import: `next build` imports every route's modules to
// collect page config, and a build must not need runtime secrets (Vercel previews
// have no DATABASE_URL). A missing URL still fails with a clear Zod message, at the
// first query instead of at boot.
function createDb() {
  // Only the pooled URL: env.ts also requires the direct one, which only drizzle-kit needs.
  const url = z.url({ protocol: /^postgres(ql)?$/ }).parse(process.env.DATABASE_URL);

  // A pool keeps a few connections open and lends one out per query: a new connection
  // costs ~50–100 ms (TCP + TLS + auth to Frankfurt), reuse is free.
  // Stored on globalThis because `next dev` re-runs this module on every save; a plain
  // `new Pool()` would leak a pool (and its connections) per edit until Neon's limit.
  // ponytail: add attachDatabasePool (@vercel/functions) at the Step 3 deploy, so idle
  // connections close cleanly when Fluid compute suspends an instance.
  const g = globalThis as { lunaPool?: Pool };
  const pool = (g.lunaPool ??= new Pool({ connectionString: url }));

  // schema: enables relational queries (db.query.photos.findMany({ with: … })).
  // casing must match drizzle.config.ts: originalKey in TS <-> original_key in Postgres.
  return drizzle({ client: pool, schema, casing: 'snake_case' });
}

let db: ReturnType<typeof createDb> | undefined;

// `??=`: created on the first call, the same instance afterwards.
export const getDb = () => (db ??= createDb());
