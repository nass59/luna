# luna

Photography portfolio (landscape + street). Spec: [`docs/SPEC.md`](docs/SPEC.md) · Claude context: [`CLAUDE.md`](CLAUDE.md).

This README is the runbook: every command and step needed to use what exists so far.

## Where things live

| What                                           | Where                                                                                                                                         |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Next.js app (`(site)` + `(admin)`)             | `apps/web`                                                                                                                                    |
| Feature code, one folder per domain            | `apps/web/src/modules/<domain>/` (`ui/`, `actions/`, `queries/`, `server/`, `client/`, `utils/`): [ADR 0001](docs/adr/0001-domain-modules.md) |
| Drizzle schema, migrations, repositories       | `packages/db`                                                                                                                                 |
| Sharp pipeline + Trigger.dev tasks             | `packages/images`                                                                                                                             |
| App + jobs secrets (DB, R2, Trigger.dev, auth) | `apps/web/.env.local` (gitignored)                                                                                                            |
| Migration / seed secrets (pooled + direct URL) | `packages/db/.env.local` (gitignored)                                                                                                         |
| Variable names (no values)                     | `.env.example`                                                                                                                                |
| Fixture photos (outside the repo)              | `~/Pictures/luna-fixtures` (`gps.jpg`, `p3.jpg`, `large-q100.jpg`, 30 others)                                                                 |
| Database                                       | Neon project `red-tooth-99163320` (Frankfurt): branch `dev` locally                                                                           |
| Buckets                                        | R2 `originals-dev` (private), `public-dev` (public r2.dev URL)                                                                                |
| Jobs dashboard                                 | [cloud.trigger.dev](https://cloud.trigger.dev) → project `proj_triqnveyokawxpoogjve` → Runs                                                   |

## First-time setup (new machine)

1. `bun install`
2. Create the two env files from `.env.example`:
   - `packages/db/.env.local`: `DATABASE_URL` (pooled) + `DATABASE_URL_UNPOOLED` (direct), Neon `dev` branch
   - `apps/web/.env.local`: `DATABASE_URL`, the `R2_*` variables, `TRIGGER_SECRET_KEY`, `BETTER_AUTH_SECRET` (`openssl rand -base64 32`), `BETTER_AUTH_URL=http://localhost:3000`
3. Log the Trigger.dev CLI in (opens the browser, once per machine):
   `bunx --cwd packages/images trigger login`
4. If the database is new: `bun run --cwd packages/db migrate`, then `bun run --cwd packages/db seed` (creates the `luna` site row)
5. Create the admin account: see [Sign in](#sign-in)

## Daily development

You need **two terminals**: the app, and the job worker.

```sh
bun run dev                          # Next.js on http://localhost:3000
bun run --cwd packages/images dev    # Trigger.dev worker: runs the photo jobs locally
```

Stop either with **Ctrl+C**. A stray worker: `pkill -f "trigger dev"`.

> Without the worker, uploads still work but photos stay in `processing`: the job
> waits in the Trigger.dev queue and runs as soon as the worker starts.

## Sign in

Everything under `/admin` needs a session; without one you land on http://localhost:3000/login.

1. **First time only:** on `/login`, enter an email and a password (12+ characters) and press **Create the admin account**. This works only while the `users` table is empty; afterwards sign-up answers 403 "Sign-up is closed".
2. On `/admin`, press **Add a passkey** (Touch ID, iCloud Keychain, 1Password…).
3. On `/admin`, **turn on two-factor**: enter your password, add the key to your authenticator app (1Password, Google Authenticator…) with the link or by typing the key, **save the 10 backup codes**, then enter a code from the app.
4. From then on: **Sign in with a passkey** (no code asked: a passkey is already two factors). Email + password still works as a fallback, followed by a code from the app or a backup code.

- Passkeys are bound to the domain in `BETTER_AUTH_URL`: the `localhost` passkey won't work in production; add a new one there.
- Sign-in is rate limited (3 tries per 10 s, then 429): wait 10 seconds.
- Lost the phone? Sign in with the passkey, or password + a backup code (each works once).
- 10 wrong codes in a row lock the code step for a while (account lockout), whatever the IP.
- Locked out locally? Delete your user (cascades to sessions, passkeys, password) on the dev branch: `delete from users;` in the Neon SQL editor, then create the account again.

## Upload a photo (what happens, step by step)

1. Sign in, then open http://localhost:3000/admin/photos.
2. Pick a JPEG (max 200 MB).
3. `createUpload`: a `photos` row is created (`uploading`) and the browser PUTs the file straight to `originals-dev`.
4. `confirmUpload`: checks the file really is a JPEG (else deletes it, `failed`), sets `processing`, triggers `photo.uploaded`.
5. The worker runs the job (~3 s per photo): 8 files (AVIF + WebP × 480/960/1600/2400 px) to `public-dev`, then the row becomes `ready` with dimensions, blurhash, EXIF, GPS and `taken_at`.
6. Check it: the worker terminal prints the run, the Trigger.dev dashboard shows its logs, and the `photos` / `photo_variants` tables show the result.

A photo stuck in `processing` → the worker isn't running. `failed` → open the run in the dashboard for the error (it was tried 3 times).

## Database

```sh
bun run --cwd packages/db generate      # after editing schema.ts: writes the SQL migration
bun run --cwd packages/db migrate       # applies migrations to the dev branch
bun run --cwd packages/db check         # migration files consistent?
bun run --cwd packages/db seed          # creates the 'luna' site (safe to re-run)
bun run --cwd packages/db reset-photos  # deletes all photo rows + originals (dev only)
```

- Changing schema.ts? Always `generate` and commit the migration in the same PR: CI fails if they disagree.
- Migrations are expand-then-contract (CLAUDE.md): add first, remove one release later.
- `reset-photos` does **not** delete the derivatives in `public-dev`; they stay as orphans (harmless in dev).

## Image pipeline

- Change widths, quality or sharpening in `packages/images/src/pipeline.ts` → **bump `PIPELINE_VERSION`** in `packages/images/src/index.ts`. Otherwise the idempotency key (`photoId:v1`) makes Trigger.dev skip photos it already processed.
- `processImage(buffer)` is pure (no R2, no DB): test or benchmark it straight on the fixture files.
- A job change is picked up live by the running worker (it rebuilds on save).

## Before every PR

```sh
vp check   # format (Oxfmt), lint (Oxlint), types (tsgo); `vp check --fix` fixes formatting
vp test    # Vitest
bun run build   # optional: the same Next build Vercel runs
```

Git flow: branch from `main` → Conventional Commit (`feat(images): …`) → push → `gh pr create` → CI (`check`) and the Vercel preview must pass → merge → then locally:

```sh
git switch main && git pull && git branch -D <branch>
```

## Troubleshooting

| Symptom                                         | Cause / fix                                                                                    |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `/admin` sends you to `/login`                  | No session (or it expired): sign in; first time, see [Sign in](#sign-in)                       |
| `Sign-up is closed`                             | An admin already exists: sign in instead                                                       |
| Passkey prompt fails / no passkey offered       | `BETTER_AUTH_URL` must match the URL in the address bar (same host and port)                   |
| `No site "luna"`                                | `bun run --cwd packages/db seed`                                                               |
| Photo stuck in `processing`                     | Start the worker: `bun run --cwd packages/images dev`                                          |
| `trigger dev` says "You must login first"       | `bunx --cwd packages/images trigger login`                                                     |
| `vp check` flags hundreds of `.trigger/…` files | `.trigger` must be in `.gitignore` (it is); it's the worker's build folder                     |
| Zod error about an env variable                 | Missing in `apps/web/.env.local` or `packages/db/.env.local`; compare with `.env.example`      |
| Upload PUT fails with 403                       | The presigned URL expired (15 min) or the file differs from the signed size/type; upload again |
