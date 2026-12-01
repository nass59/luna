'use client';

// Two-factor setup, in two steps:
// 1. password -> the server creates a TOTP secret + 10 backup codes (not active yet);
// 2. a first code from the app -> proves the app has the secret, two-factor turns on.
// Without step 2, a typo in the secret would lock the password path out for good.
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { authClient } from '@/modules/auth/client/auth-client';

type Pending = { secret: string; uri: string; backupCodes: string[] };

// Reads a text field from a submitted form ('' if missing).
const field = (form: HTMLFormElement, name: string) => {
  const value = new FormData(form).get(name);

  return typeof value === 'string' ? value.trim() : '';
};

export function TwoFactorSetup() {
  const router = useRouter();
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState('');

  async function start(password: string) {
    // Password again, even signed in: a stolen session alone can't change the
    // account's second factor.
    const { data, error } = await authClient.twoFactor.enable({ password, method: 'totp' });
    // The response type also covers the email-OTP method (no secret); narrow to TOTP.
    if (error || data.method !== 'totp') {
      setError(error?.message ?? 'Could not start two-factor setup');

      return;
    }
    // otpauth://totp/Luna:me@x?secret=BASE32...&issuer=Luna: the secret is what the
    // authenticator app needs if you type it instead of opening the link.
    const secret = new URL(data.totpURI).searchParams.get('secret') ?? '';
    setError('');
    setPending({ secret, uri: data.totpURI, backupCodes: data.backupCodes });
  }

  async function confirm(code: string) {
    const { error } = await authClient.twoFactor.verifyTotp({ code });
    if (error) {
      setError(error.message ?? 'Wrong code');

      return;
    }
    // Re-renders the server part: AccountStatus now reads twoFactorEnabled = true.
    router.refresh();
  }

  if (!pending) {
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void start(field(event.currentTarget, 'password'));
        }}
      >
        <p>
          <label>
            Turn on two-factor, password{' '}
            <input name="password" type="password" autoComplete="current-password" required />
          </label>{' '}
          <button type="submit">Continue</button>
        </p>
        <p role="alert">{error}</p>
      </form>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void confirm(field(event.currentTarget, 'code'));
      }}
    >
      {/* ponytail: no QR code (would add a dependency for a one-time screen). The
          otpauth link opens 1Password / authenticator apps on the same device; the
          secret can be typed into any app. */}
      <p>
        Add to your authenticator: <a href={pending.uri}>open in app</a>, or enter the key{' '}
        <code>{pending.secret}</code>
      </p>
      <p>
        Backup codes, each works once if you lose the phone. Save them now, they won't be shown
        again:
      </p>
      <ul>
        {pending.backupCodes.map((code) => (
          <li key={code}>
            <code>{code}</code>
          </li>
        ))}
      </ul>
      <p>
        <label>
          Code from the app{' '}
          <input
            name="code"
            inputMode="numeric"
            pattern="\d{6}"
            autoComplete="one-time-code"
            required
          />
        </label>{' '}
        <button type="submit">Turn on</button>
      </p>
      <p role="alert">{error}</p>
    </form>
  );
}
