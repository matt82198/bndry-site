# bndry.dev

Threads about trust boundaries and a filterable marketplace registry of runtime guardrails. Developers open a channel, read the threads in it, sketch a system as a boundary diagram, and pin critiques to the node that worries them. The Registry lists official `@bndry.dev/*` packages alongside community submissions, with one-click copy install commands and a feature/bug tracker.

The official guardrails live in [matt82198/bndry](https://github.com/matt82198/bndry), a Claude Code plugin marketplace. This repository is the site.

## Pages

| Route | What it is |
|---|---|
| `/` and `/registry` | Registry opens by default. Search official `@bndry.dev/*` packages and community submissions, copy install commands and managed settings, or submit feedback. `/guardrails` redirects to `/registry`. |
| `/channels` | Browse and search threads across visible channels or filter by channel. Open a question to reply, react with an emoji, or select a diagram node. Only user votes count. Old home links with `?thread=` or `?channel=` redirect here and keep the query string. |
| `GET /health` | Probes SQLite on every request. Returns 503 if the database is unwritable or locked. |

## Keeping the Registry current

Run `node scripts/sync-catalog.mjs --check` to compare the catalog with one commit of the public marketplace and the public npm registry. The daily **Registry audit** runs `--audit`, which also fails if any merged plugin is still waiting for its version on npm. Both commands leave the checkout untouched.

Run `node scripts/sync-catalog.mjs` to update the catalog. Review the diff, add roles and hook labels for new plugins, and verify open PR links for entries still in review. The npm button appears only when the default install resolves to the declared version. A missing package or a different version keeps the marketplace install available. Registry errors stop the update.

Build and test before opening a PR. For an outstanding release, check the package manifests and the [bndry release workflow](https://github.com/matt82198/bndry/blob/main/.github/workflows/publish.yml). After publication, sync again and verify the deployed homepage and `/api/registry`.

## Identity: no password

Anyone can read, browse, and filter. To post a thread, submit a registry package, or file a feature request / bug report, claim a `@username` with an email and a phone number. There is no sign-in step and no password anywhere.

- The `@username` is public. The email and phone number are never shown.
- All three are unique IDs. A second claim that reuses any one of them is refused with `409`.
- Email and phone are stored only as `HMAC-SHA256` digests. The key is a random 32-byte `bndry-pepper.bin` (mode `0600`) created beside the SQLite file, outside `dist/`.
- Entering the same `(username, email, phone)` from another browser returns the same account (`200`). Any partial match is `409`, and the error never says who owns the value.
- Phone numbers are compared as digits, so `(312) 555-0199`, `312-555-0199` and `+1 312 555 0199` are the same number.
- Private channels are invisible to non-members. Invite by `@username`, registered email or registered phone; the email or phone only resolves to a username and is never echoed.

## API

All routes take and return JSON, check the request origin, cap bodies at 32 KiB, and rate-limit writes per client address (using `Fly-Client-IP` / `X-Forwarded-For` when `BNDRY_TRUST_PROXY=1`, counting failed writes as well).

| Route | Purpose |
|---|---|
| `GET /api/forum` | Channels, threads and replies the caller may see. Send `X-Bndry-User-Id` to include private channels. |
| `POST /api/users` | Claim or reclaim a `@username` (`username`, `email`, `phone`). |
| `POST /api/channels` | Create a public or private channel. |
| `POST /api/channels/invite` | Add a registered user to a private channel. |
| `POST /api/threads` | Start a thread, optionally with a boundary diagram. |
| `POST /api/replies` | Reply, optionally pinned to a node and tagged. |
| `POST /api/reactions` | Toggle a reaction on a reply. |
| `GET /api/registry` | Official + community registry packages and submitted feature/bug reports. |
| `POST /api/registry` | Submit a community package (reserves `@bndry.dev/*`, rejects shell metacharacters in install commands). |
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
