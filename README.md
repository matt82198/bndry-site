# bndry.dev

## Hosting

Use Node.js 24 with built-in SQLite. Run `npm ci`, `npm run build`, then
`npm start`. One process serves the built pages and `/api/contributions`
on `0.0.0.0`. Restart after rebuilding to load the new pages.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8080` | HTTP listener port |
| `BNDRY_DB_PATH` | `data/contributions.sqlite` | SQLite file outside the public build |
| `BNDRY_TRUST_PROXY` | off | Set to `1` to honor `X-Forwarded-Proto: https` when checking the request origin |

Mount the database directory on a **persistent disk**. The container entrypoint
starts as root to give `node` ownership and write access to the mounted
`/app/data` directory, then runs the server as `node`. It leaves existing
files untouched. If reusing a database, ensure `node` can write to it.
Run **exactly one writer instance**, including during updates. The server
creates missing directories and exits if it cannot open a writable database.
`GET /health` returns 200 when SQLite answers and the paths are writable,
or 503 on failure.

Enable `BNDRY_TRUST_PROXY=1` only when a trusted TLS proxy is the sole route
to the server. Have it preserve the public `Host` (including any port) and
the browser's `Origin`, and overwrite client-supplied `X-Forwarded-Proto`
with the original scheme. A single value of `https` allows an HTTPS origin
matching `Host` over an HTTP upstream connection. The server always ignores
`X-Forwarded-Host`. Clients sharing one proxy address also share its write limit.

## Deploy on Fly

Before deploying, confirm the app name (`bndry`) and primary region (`ord`)
in `fly.toml`. Use one volume named `bndry_data` in that region. The config
mounts it at `/app/data` and enables `BNDRY_TRUST_PROXY=1` because Fly
terminates TLS and forwards HTTP to Node.

When ready, deploy with `--ha=false` and keep exactly one Machine, including
during updates. Leave horizontal autoscaling off. The idle minimum of zero
lets the sole Machine stop and restart with its volume on demand. It sets no
upper limit, so verify the total Machine count is one even when stopped.
Check that `GET /health` returns 200 and test a browser submission separately.
