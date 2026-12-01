'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { authClient } from '@/modules/auth/client/auth-client';

export function AccountMenu() {
  const router = useRouter();
  const [message, setMessage] = useState('');

  async function addPasskey() {
    // The browser (or password manager) creates a key pair bound to this domain and
    // sends only the public key. Needs a session: you can't add a passkey to an
    // account you aren't signed in to.
    const { error } = await authClient.passkey.addPasskey();
    setMessage(error ? `Passkey not added: ${error.message}` : 'Passkey added');
  }

  async function signOut() {
    // Deletes the session row and the cookie, so the old cookie is useless even if copied.
    await authClient.signOut();
    router.push('/login');
  }

  return (
    <p>
      <button type="button" onClick={addPasskey}>
        Add a passkey
      </button>{' '}
      <button type="button" onClick={signOut}>
        Sign out
      </button>
      {/* <output>: an implicit live region, screen readers announce the result. */}
      <output> {message}</output>
    </p>
  );
}
