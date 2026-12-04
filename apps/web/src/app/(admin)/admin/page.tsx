// /admin: placeholder dashboard (SPEC: recent uploads, queue, stats come later).
// For now: who's signed in, two-factor and passkey setup, sign out.
import Link from 'next/link';
import { Suspense } from 'react';
import { AccountMenu } from '@/modules/auth/ui/account-menu';
import { AccountStatus } from '@/modules/auth/ui/account-status';

// The layout's `instant = false` covers the layout only: each page below is still
// expected to navigate instantly. So the page itself stays static (heading, link,
// buttons) and only the session-dependent part streams in behind <Suspense>.
export default function AdminHome() {
  return (
    <main>
      <h1>Admin</h1>
      {/* One empty line as placeholder: the email line arrives in its place. */}
      <Suspense fallback={<p>&nbsp;</p>}>
        <AccountStatus />
      </Suspense>
      <p>
        <Link href="/admin/photos">Upload photos</Link>
      </p>
      <p>
        <Link href="/admin/series">Series</Link>
      </p>
      <AccountMenu />
    </main>
  );
}
