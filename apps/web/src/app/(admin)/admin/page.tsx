// /admin: placeholder dashboard (SPEC: recent uploads, queue, stats come later).
// For now: who's signed in, passkey setup, sign out.
import Link from 'next/link';
import { Suspense } from 'react';
import { requireAdmin } from '@/modules/auth/server/require-admin';
import { AccountMenu } from '@/modules/auth/ui/account-menu';

// The layout's `instant = false` covers the layout only: each page below is still
// expected to navigate instantly. So the page itself stays static (heading, link,
// buttons) and only the session-dependent line streams in behind <Suspense>.
export default function AdminHome() {
  return (
    <main>
      <h1>Admin</h1>
      {/* Same element with a non-breaking space: one line tall, no shift when the email arrives. */}
      <Suspense fallback={<p>&nbsp;</p>}>
        <SignedInAs />
      </Suspense>
      <p>
        <Link href="/admin/photos">Upload photos</Link>
      </p>
      <AccountMenu />
    </main>
  );
}

// Shows the email: private data, so it checks the session on its own (see layout.tsx).
async function SignedInAs() {
  const { user } = await requireAdmin();

  return <p>Signed in as {user.email}</p>;
}
