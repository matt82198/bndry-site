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
