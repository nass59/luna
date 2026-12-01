# Code is organised in domain modules with a fixed folder vocabulary

The web app's code lives in `apps/web/src/modules/<domain>/` (auth, photos, later series, gallery…), one module per domain, shared by the admin and the public site; `app/` only holds routes that compose modules. Inside a module, code goes into a fixed set of folders, each created only when first needed, and files are named after what they do (`actions/upload.ts`, not `actions/upload-actions.ts`):

| Folder     | Contains                                                                            |
| ---------- | ----------------------------------------------------------------------------------- |
| `ui/`      | React components (server and client)                                                |
| `actions/` | `'use server'` files: mutations the browser can call                                |
| `queries/` | server-only reads for rendering (`'use cache'`, repositories)                       |
| `server/`  | other server-only code: auth instance, guards, storage clients                      |
| `client/`  | browser-only code that isn't a component (the auth client)                          |
| `utils/`   | pure functions only: no React, no I/O, no Next. Learning-track algorithms live here |

Rules: **no barrel files**, ever (every import names the real file, so a client component never pulls server code or a whole module into its bundle). **Imports flow one way**: `app/ → modules/ → components/ → packages`; modules may import each other but never in a cycle, and nothing imports `app/`. Cycles are caught by lint (`import/no-cycle`); the direction and the no-barrel rule by `apps/web/src/architecture.test.ts` (oxlint can't scope `no-restricted-imports` to a folder yet). Domain-free components go in `apps/web/src/components/` (no shared UI package until a second app exists). `@luna/db` mirrors the split: `repositories/<domain>.ts`, exported through a `./repositories/*` wildcard.

## Considered options

- **Modules by area (admin / site):** rejected, a change to "photo" would span both.
- **Flat role-named files (`photos-actions.ts`) with only `ui/` as a folder:** fewer single-file folders, but fixed folders were preferred for predictability.
- **Feature-Sliced Design:** too much ceremony for one developer; only its downward-imports rule was kept.
- **Vertical slices per use case, colocation in `app/`, one workspace package per domain:** shared photo code would have no home, or (packages) the setup cost isn't earned with a single app.
