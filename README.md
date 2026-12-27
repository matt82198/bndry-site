# bndry.dev

## Package pages

Open `/packages/permissions` for a working example. Each catalog entry gets a README, architecture and public discussion. The build pins developer documentation to the same GitHub commit as the marketplace. A preview uses the reviewed local guide until its source lands. The original README remains linked. Install status and permission guidance use the site's verified instructions.

Add the summary, example, three architecture steps and limitation to `src/data/guides.json` using the package ID. For a custom diagram, provide `src/package-pages/<id>.html` and optionally `<id>.css`. Use a static HTML fragment with classes. The build strips active content and the browser isolates the result in a sandbox with external requests disabled. Use the three text steps to describe the diagram for assistive technology.

Stars are per account. Package discussions show the newest 100 comments. Both use the existing SQLite volume and write limits.


The homepage demonstrates a denied edit and a shell retry in Claude Code. It gives visitors one install command for [permissions](https://github.com/matt82198/bndry/tree/main/plugins/permissions). The example is illustrative. The separate environment-file Edit rules in the managed settings sample are the tested fallback.

## Pages

| Route | Purpose |
|---|---|
| `/` | Permissions install, verification and limits |
| `/registry` | Currently published versions on npm. Upcoming covers marketplace-only versions and proposals. |
| `/channels` | Seeded threads are marked Example. User threads keep their original attribution. Legacy channel and thread URLs redirect here. |
| `/privacy` | Account data and retention |
| `/registry.json`, `/robots.txt`, `/llms.txt` | Machine-readable catalog and discovery |
| `/managed-settings.json` | Reviewable example for admins. Preserve existing restrictions. |
| `/health` | SQLite readiness check |

## Registry builds

`npm run build` refreshes the catalog from one marketplace revision, GitHub's open PRs and public npm metadata before Astro renders it. New proposals need a curated record with the matching plugins/{id} branch. Review hook labels, summaries and roles when changing packages. The Docker runtime copies the build's catalog so the API agrees with the HTML. The daily audit reports pending npm releases. A metadata error stops the build. The site never runs submitted package code.

`node scripts/check-installs.mjs` tests the displayed commands on Linux in fresh home directories. CI uses Claude Code 2.1.346 and Node 24.19.0. The npm command adds the dependency. To load it for one session, pass the installed directory to Claude Code with `--plugin-dir`.

For a separate managed settings check, run `node scripts/check-managed.mjs` on Linux after building. It needs bubblewrap with user namespaces, /usr/bin/node with Node 22.16+ and the native Claude Code 2.1.346 binary on PATH. It installs from GitHub in a throwaway config. A local endpoint then scripts the same Read and Edit calls against a dummy file. A control must write before the checks for a loaded module, throwing handler and missing plugin can pass. No live model tokens are used.

## Identity

Reading and installing require no account. To offer GitHub sign-in, configure an OAuth app with callback `https://bndry.dev/` and supply `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` to the server. The browser checks state and uses PKCE. The server exchanges the authorization code, reads the profile, discards the token and binds to a keyed digest of the immutable ID. No automatic linking by email or handle.

Local registration uses a public username, hidden email and a random recovery key. Save the key before signing up. The server uses domain-separated HMAC-SHA256 with the existing 32-byte key file beside SQLite. The old phone_hash column holds a distinct recovery digest for new records. Old phone hashes are never used for authentication or invitations. Existing browser IDs continue to work. Previous phone-based users cannot reclaim by phone. Retain the database and key together.

Community package submission is disabled on the server and in the UI. Existing rows are retained but excluded. Feature requests and bug reports are separate.

## API

All routes take and return JSON, check the request origin, cap bodies at 32 KiB, and rate-limit writes per client address (using `Fly-Client-IP` / `X-Forwarded-For` when `BNDRY_TRUST_PROXY=1`, counting failed writes as well).

| Route | Purpose |
|---|---|
| `GET /api/forum` | Channels, threads and replies the caller may see. Send `X-Bndry-User-Id` to include private channels. |
| `POST /api/users` | Local registration or GitHub code exchange. |
| `POST /api/channels` | Create a public or private channel. |
| `POST /api/channels/invite` | Add a registered user to a private channel. |
| `POST /api/threads` | Start a thread, optionally with a boundary diagram. |
| `POST /api/replies` | Reply, optionally pinned to a node and tagged. |
| `POST /api/reactions` | Toggle a reaction on a reply. |
| `GET /api/registry` | Official registry packages and submitted feature/bug reports. |
| `POST /api/registry` | Disabled (405). |
| `GET /api/feedback` | Submitted feature requests and bug reports. |
| `POST /api/feedback` | File a feature request or bug report under your `@username`. |

## Develop

```bash
npm ci
npm run build   # tests read dist/, so build before testing
npm test        # node --test across tests/
npm start       # serves dist/ and the API on PORT (default 8080)
```

The `svgo` overrides keep Astro 7 on patched CSS selector and DOM packages. When SVGO supports those versions directly, remove the overrides, regenerate the lockfile and run `npm ci`, `npm audit`, the build and the tests. The SVG test checks that selectors still style the intended paths.

## Hosting

`fly.toml` names the app `bndry` and mounts volume `bndry_data` at `/app/data` in `iad` with `BNDRY_TRUST_PROXY=1`. Deploy strictly with `fly deploy --ha=false` (single SQLite writer).

## License

The site and the official packages are free to use. Every official package is MIT.

## Emoji data

The picker loads [unicode-emoji-json](./public/unicode-emoji-json-LICENSE.txt) data from the site when opened. No external requests are needed.
