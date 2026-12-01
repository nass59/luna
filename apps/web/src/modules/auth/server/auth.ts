// Better Auth, server side (SPEC security: admin auth). One user, two ways in:
// - email + password: only to create the account and as a fallback;
// - passkey: the everyday sign-in, added from /admin once signed in.
// Password sign-in also asks for a TOTP code once two-factor is set up (/admin).
import 'server-only';
import { passkey } from '@better-auth/passkey';
import { authDatabase, hasAnyUser } from '@luna/db/auth';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { twoFactor } from 'better-auth/plugins';
import { z } from 'zod';

function createAuth() {
  const env = z
    .object({
      // Signs the session cookie and encrypts secrets. `openssl rand -base64 32`.
      BETTER_AUTH_SECRET: z.string().min(32),
      // Where the app runs (http://localhost:3000 in dev). Also the passkey origin:
      // a passkey is bound to this domain and won't work on any other.
      BETTER_AUTH_URL: z.url(),
    })
    .parse(process.env);

  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    database: authDatabase(),
    emailAndPassword: { enabled: true, minPasswordLength: 12 },
    // Sign-up closed after the first user (SPEC). Checked in the hook that runs
    // right before the INSERT, so every path that creates a user goes through it.
    // ponytail: two sign-ups in the same millisecond could both pass; only matters
    // in the first minute of the site's life, while I'm the only one who knows the URL.
    databaseHooks: {
      user: {
        create: {
          before: async () => {
            if (await hasAnyUser()) {
              throw new APIError('FORBIDDEN', { message: 'Sign-up is closed' });
            }
          },
        },
      },
    },
    // Default limits (100 req / 10 s, stricter on sign-in), stored in Postgres so
    // they hold across Vercel instances. Off in dev by default: forced on here.
    rateLimit: { enabled: true, storage: 'database' },
    plugins: [
      passkey({
        rpID: new URL(env.BETTER_AUTH_URL).hostname,
        rpName: 'Luna',
      }),
      // TOTP (RFC 6238: 6 digits, 30 s) + 10 one-use backup codes. Only the password
      // path is affected: passkey sign-in is already two factors (device + unlock).
      // `issuer` is the name the authenticator app shows next to the code.
      twoFactor({ issuer: 'Luna' }),
    ],
  });
}

let auth: ReturnType<typeof createAuth> | undefined;

// Lazy for the same reason as getDb(): `next build` imports this file without secrets.
export const getAuth = () => (auth ??= createAuth());
