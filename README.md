# bndry.dev

## Hosting

Use Node.js 24 with built-in SQLite. Run `npm ci`, `npm run build`, then
`npm start`. One process serves the built pages and `/api/contributions`
on `0.0.0.0`. Restart after rebuilding to load the new pages.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8080` | HTTP listener port |
| `BNDRY_DB_PATH` | `data/contributions.sqlite` | SQLite file outside the public build |

Mount the database directory on a **persistent disk** writable by the service
user. The Docker image runs as `node` and declares `/app/data` as its volume.
Run **exactly one writer instance**, including during updates. The server
creates missing directories and exits if it cannot open a writable database.
`GET /health` returns 200 when SQLite answers and the paths are writable,
or 503 on failure.

For HTTPS, have the TLS proxy validate the browser's `Origin` against the
public origin and translate only an exact match to `http://<upstream Host>`.
The handler checks the scheme and host it receives. Clients sharing one
proxy address also share its write limit.

## Deploy on Fly

Before deploying, confirm the app name (`bndry`) and primary region (`ord`)
in `fly.toml`. Use one volume named `bndry_data` in that region. The mounted
`/app/data` directory must be writable by `node` for SQLite to start.

**Resolve HTTPS origin handling before accepting contributions.** Fly terminates
TLS and forwards HTTP to Node. The current handler rejects a browser's
`Origin: https://bndry.dev` with 403 on that connection. Use the validating
proxy described above or update the handler to check the configured public
origin. Forcing HTTPS alone leaves this check unresolved.

When ready, deploy with `--ha=false` and keep exactly one Machine, including
during updates. Leave horizontal autoscaling off. The idle minimum of zero
lets the sole Machine stop and restart with its volume on demand. It sets no
upper limit, so verify the total Machine count is one even when stopped.
Check that `GET /health` returns 200 and test a browser submission separately.
