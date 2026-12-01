// Locks all of /admin. The session check runs before anything renders: no shell,
// no heading, nothing streams to a visitor who isn't signed in.
import type { ReactNode } from 'react';
import { requireAdmin } from '@/modules/auth/server/require-admin';

// Cache Components would otherwise reject an `await` on request data (the cookie)
// outside <Suspense>. false = this segment is allowed to block. Right for an admin:
// one user, and a placeholder shell would only show visitors what's behind it.
export const instant = false;

export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requireAdmin();

  return children;
}
// Not the only check: on client-side navigation between two /admin pages Next can
// fetch the page without re-running this layout. So pages that read private data,
// and every server action, still call requireAdmin() themselves.
