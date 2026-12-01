// Site repository. Repositories are the app's only way into the database: one file
// per domain (ADR 0001), plain functions, no repository class.
import 'server-only';
import { eq } from 'drizzle-orm';
import { getDb } from '../client';
import { sites, type SiteId } from '../schema';

// slug is UNIQUE, so Postgres has a B-tree index on it: O(log n) lookup, no table scan.
// Phase A: always 'luna'. Phase B: the slug comes from the request's domain.
export async function getSiteIdBySlug(slug: string): Promise<SiteId | undefined> {
  // Select only id: no need to load the settings jsonb.
  const [row] = await getDb().select({ id: sites.id }).from(sites).where(eq(sites.slug, slug));

  // noUncheckedIndexedAccess types `row` as possibly undefined (no site found).
  return row?.id;
}
