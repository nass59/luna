'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { authClient } from '@/modules/auth/client/auth-client';

export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState('');
  // true after a correct password when two-factor is on: the second step shows.
  const [needsCode, setNeedsCode] = useState(false);

  async function done(result: { data?: unknown; error: { message?: string | undefined } | null }) {
    if (result.error) {
      setError(result.error.message ?? 'Sign-in failed');

      return;
    }
    // Password right, but no session yet: the server set a short-lived (10 min)
    // two-factor cookie and waits for a code.
    if (typeof result.data === 'object' && result.data && 'twoFactorRedirect' in result.data) {
      setError('');
      setNeedsCode(true);

      return;
    }
    router.push('/admin');
  }

  async function withCode(code: string) {
    // One field for both: authenticator codes are 6 digits, backup codes aren't.
    // A backup code works once, for when the phone is lost.
    await done(
      /^\d{6}$/.test(code)
        ? await authClient.twoFactor.verifyTotp({ code })
        : await authClient.twoFactor.verifyBackupCode({ code }),
    );
  }

  async function withPasskey() {
    // No email asked: the browser lists the passkeys it has for this domain.
    await done(await authClient.signIn.passkey());
  }

  async function withPassword(form: FormData, signUp: boolean) {
    // Both inputs are text fields, so every entry is a string (a File only comes from
    // <input type="file">). The server validates them anyway.
    const { email = '', password = '' } = Object.fromEntries(form) as Record<string, string>;
    // Sign-up only works while no user exists (closed on the server, auth.ts):
    // it's how the admin account is created the first time.
    await done(
      signUp
        ? await authClient.signUp.email({ email, password, name: email })
        : await authClient.signIn.email({ email, password }),
    );
  }

  if (needsCode) {
    return (
      <>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const code = new FormData(event.currentTarget).get('code');
            void withCode(typeof code === 'string' ? code.trim() : '');
          }}
        >
          <p>
            <label>
              Code from your authenticator app, or a backup code{' '}
              {/* one-time-code: iOS/Android offer the code from SMS or the password manager. */}
              <input name="code" autoComplete="one-time-code" required />
            </label>
          </p>
          <p>
            <button type="submit">Verify</button>
          </p>
        </form>
        <p role="alert">{error}</p>
      </>
    );
  }

  return (
    <>
      <p>
        <button type="button" onClick={withPasskey}>
          Sign in with a passkey
        </button>
      </p>
      {/* The submitter tells which button was used: sign in (default) or create. */}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const submitter = (event.nativeEvent as SubmitEvent).submitter;
          void withPassword(new FormData(event.currentTarget), submitter?.id === 'create');
        }}
      >
        <p>
          <label>
            Email <input name="email" type="email" autoComplete="username" required />
          </label>
        </p>
        <p>
          <label>
            Password{' '}
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              minLength={12}
              required
            />
          </label>
        </p>
        <p>
          <button type="submit">Sign in</button>{' '}
          <button type="submit" id="create">
            Create the admin account (first run only)
          </button>
        </p>
      </form>
      <p role="alert">{error}</p>
    </>
  );
}
