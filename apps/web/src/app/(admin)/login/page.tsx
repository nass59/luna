// /login. Static: no data, so it prerenders and loads instantly. Outside /admin on
// purpose: the admin layout would redirect here, in a loop.
import type { Metadata } from 'next';
import { LoginForm } from '@/modules/auth/ui/login-form';

// Nothing here for search engines.
export const metadata: Metadata = { title: 'Sign in', robots: { index: false } };

export default function LoginPage() {
  return (
    <main>
      <h1>Sign in</h1>
      <LoginForm />
    </main>
  );
}
