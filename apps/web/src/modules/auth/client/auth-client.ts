// Better Auth, browser side: typed fetch wrappers around /api/auth/*.
// Only imported by the admin's client components, so it never reaches public pages.
import { passkeyClient } from '@better-auth/passkey/client';
import { twoFactorClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';

// No baseURL: same origin as the page.
export const authClient = createAuthClient({ plugins: [passkeyClient(), twoFactorClient()] });
