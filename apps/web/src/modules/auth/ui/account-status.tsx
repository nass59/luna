// Who's signed in and whether two-factor is on. Server component: reads the session.
import { requireAdmin } from '@/modules/auth/server/require-admin';
import { TwoFactorSetup } from '@/modules/auth/ui/two-factor-setup';

// Shows private data, so it checks the session on its own (see admin/layout.tsx).
export async function AccountStatus() {
  const { user } = await requireAdmin();

  return (
    <>
      <p>Signed in as {user.email}</p>
      {/* `?? false`: the column is nullable (Better Auth's schema), null = never set up. */}
      {(user.twoFactorEnabled ?? false) ? <p>Two-factor: on</p> : <TwoFactorSetup />}
    </>
  );
}
