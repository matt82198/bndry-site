# bndry.dev

Threads about trust boundaries. Developers open a channel, read the threads in it, sketch a system as a boundary diagram, and pin critiques to the node that worries them. A second page lists the `@bndry.dev/*` guardrails that came out of those threads.

The guardrails live in [matt82198/bndry](https://github.com/matt82198/bndry), a Claude Code plugin marketplace. This repository is the site.

## Pages

| Route | What it is |
|---|---|
| `/` and `/channels` | Channels and their threads. The page opens straight into a thread, with one dismissible tip on how to use it. Threads can carry a boundary diagram (`[Client] -> [Gateway] : request`, `-->` for an untrusted crossing) that replies pin to, and it exports to Mermaid. |
| `/guardrails` | The four packages, `@bndry.dev/permissions`, `@bndry.dev/hook-guidance`, `@bndry.dev/maps` and `@bndry.dev/review-workflow`, with install commands and a fail-closed `managed-settings.json` example. Nothing is applied to your machine. |
| `GET /health` | Probes SQLite on every request. Returns 503 if the database is unwritable or locked. |

## Identity: no password

Anyone can read. To post, claim a `@username` with an email and a phone number. There is no sign-in step and no password anywhere.

- The `@username` is public. The email and phone number are never shown.
- All three are unique IDs. A second claim that reuses any one of them is refused with `409`.
- Email and phone are stored only as `HMAC-SHA256` digests. The key is a random 32-byte `bndry-pepper.bin` (mode `0600`) created beside the SQLite file, outside `dist/`. Plain SHA-256 would not do: a 10-digit phone number can be brute-forced offline in seconds.
- Entering the same `(username, email, phone)` from another browser returns the same account (`200`). Any partial match is `409`, and the error never says who owns the value.
- Phone numbers are compared as digits, so `(312) 555-0199`, `312-555-0199` and `+1 312 555 0199` are the same number.
- Private channels are invisible to non-members. Invite by `@username`, registered email or registered phone; the email or phone only resolves to a username and is never echoed.

The browser keeps the returned `id` in local storage and sends it with writes. Anyone who learns the id can post as that user, so treat it like a session cookie. Seeded author names cannot be claimed.

## API

All routes take and return JSON, check the request origin, cap bodies at 32 KiB, and rate-limit writes per address.

| Route | Purpose |
|---|---|
| `GET /api/forum` | Channels, threads and replies the caller may see. Send `X-Bndry-User-Id` to include private channels. |
| `POST /api/users` | Claim or reclaim a `@username` (`username`, `email`, `phone`). |
| `POST /api/channels` | Create a public or private channel. |
| `POST /api/channels/invite` | Add a registered user to a private channel. |
| `POST /api/threads` | Start a thread, optionally with a boundary diagram. |
| `POST /api/replies` | Reply, optionally pinned to a node and tagged. |
| `POST /api/reactions` | Toggle a reaction on a reply. |

## How it is built

- Astro 7 for the pages, built to `dist/`.
- `server/serve.mjs`: one Node 24 process that serves `dist/` and mounts `server/forum.mjs`, which uses the built-in `node:sqlite`. Astro is the only dependency, and only at build time.
- `src/scripts/identity.js` holds the username, email and phone rules. The browser and the server import the same functions.

## Develop

```bash
npm ci
npm run build   # tests read dist/, so build before testing
npm test        # node --test across tests/
npm start       # serves dist/ and the API on PORT (default 8080)
```

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8080` | HTTP listener port |
| `BNDRY_DB_PATH` | `data/contributions.sqlite` | SQLite file, outside the public build. The pepper file is written beside it. |
| `BNDRY_TRUST_PROXY` | off | Set to `1` to honor `X-Forwarded-Proto: https` when checking the request origin |

The tests cover the identity rules and the API, the built pages (no password field, no leftover portfolio or question-and-answer copy), the dismissible tip, WCAG AA contrast on the theme, and the Fly and container configuration.

## Hosting

Mount the database directory on a **persistent disk** and run **exactly one writer**, including during updates. The container entrypoint starts as root to give `node` ownership of the mounted `/app/data`, then runs the server as `node`. Back up the pepper file with the database: without it, existing emails and phone numbers can no longer be matched.

Enable `BNDRY_TRUST_PROXY=1` only when a trusted TLS proxy is the sole route to the server. Have it preserve the public `Host` and the browser's `Origin`, and overwrite any client-supplied `X-Forwarded-Proto`. The server always ignores `X-Forwarded-Host`.

### Fly

`fly.toml` names the app `bndry` and uses region `iad`. The volume `bndry_data` mounts at `/app/data`.

```bash
fly deploy --ha=false
fly status          # confirm exactly one Machine, even when stopped
curl -i https://bndry.dev/health
```

Keep exactly one Machine and leave horizontal autoscaling off. Check the Machine count after every deploy.

## License

The site and the guardrails are free to use. Every package listed is MIT.
