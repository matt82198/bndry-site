# bndry.dev

Threads about trust boundaries and a filterable marketplace registry of runtime guardrails. Developers open a channel, read the threads in it, sketch a system as a boundary diagram, and pin critiques to the node that worries them. The Registry lists official `@bndry.dev/*` packages alongside community submissions, with one-click copy install commands and a feature/bug tracker.

The official guardrails live in [matt82198/bndry](https://github.com/matt82198/bndry), a Claude Code plugin marketplace. This repository is the site.

## Pages

| Route | What it is |
|---|---|
| `/` and `/channels` | Channels and their threads. The page opens straight into a thread, with one dismissible tip on how to use it. Threads can carry a boundary diagram (`[Client] -> [Gateway] : request`, `-->` for an untrusted crossing) that replies pin to, and it exports to Mermaid. |
| `/registry` | Filterable marketplace of official `@bndry.dev/*` packages (`@bndry.dev/permissions`, `@bndry.dev/hook-guidance`, `@bndry.dev/maps`, `@bndry.dev/review-workflow`) and community submissions, one-click `Copy install command` / `Copy npm install` buttons, a fail-closed `managed-settings.json` copy button, and a feature request / bug report board. `/guardrails` redirects `308` to `/registry`. |
| `GET /health` | Probes SQLite on every request. Returns 503 if the database is unwritable or locked. |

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

## Hosting

`fly.toml` names the app `bndry` and mounts volume `bndry_data` at `/app/data` in `iad` with `BNDRY_TRUST_PROXY=1`. Deploy strictly with `fly deploy --ha=false` (single SQLite writer).

## License

The site and the official packages are free to use. Every official package is MIT.
