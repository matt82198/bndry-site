# bndry.dev

Where developers at the boundary of what their tools can tell them ask each other for help: channels with questions, system diagrams you can pin critiques to, and a registry of the guardrails that came out of those threads.

The guardrails live in [matt82198/bndry](https://github.com/matt82198/bndry), a Claude Code plugin marketplace. This repository is the site.

## Pages

| Route | What it is |
|---|---|
| `/` and `/channels` | Channels, questions, answers, and system diagrams with node-pinned critiques. |
| `/hub` | Registry of the packages, with search, test commands, and a form to propose a rule pack. |
| `/primitives` | A browser replay of `mbt:v2` Merkle inclusion and absence proofs, plus reference notes. |
| `/studies` | Four field notes and a simulator for the trace and receipt scenarios they describe. |
| `/pricing` | Config lab. The route name is historical; the page generates a `managed-settings.json` you can review. Nothing is applied to your machine. |

Channels and replies are saved in the visitor's browser. Contributions (rule-pack proposals, replications, presets, proof vectors) go to a small server API and are stored in SQLite, labelled unverified.

## How it is built

- Astro 7 for the pages, built to `dist/`.
- `server/serve.mjs`: one Node 24 process that serves `dist/` and `/api/contributions`, using the built-in `node:sqlite`. No other runtime dependency beyond Astro at build time.
- `GET /health` probes SQLite on every request and returns 503 if the database is unwritable or locked.
- The contribution API checks the request origin, rate-limits writes, and rejects malformed or oversized fields before storing anything.

## Develop

```bash
npm ci
npm run build   # tests read dist/, so build before testing
npm test        # node --test across tests/
npm start       # serves dist/ and the API on PORT (default 8080)
```

CI runs the same three commands on every pull request.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8080` | HTTP listener port |
| `BNDRY_DB_PATH` | `data/contributions.sqlite` | SQLite file outside the public build |
| `BNDRY_TRUST_PROXY` | off | Set to `1` to honor `X-Forwarded-Proto: https` when checking the request origin |

The test suite includes WCAG AA contrast checks on the theme, keyboard and focus behavior for dialogs, the forum's membership rules, and a check that the registry lists only MIT packages with public install commands.

## Hosting

Mount the database directory on a **persistent disk** and run **exactly one writer**, including during updates. The container entrypoint starts as root to give `node` ownership of the mounted `/app/data`, then runs the server as `node`. The server creates missing directories and exits if it cannot open a writable database.

Enable `BNDRY_TRUST_PROXY=1` only when a trusted TLS proxy is the sole route to the server. Have it preserve the public `Host` (including any port) and the browser's `Origin`, and overwrite any client-supplied `X-Forwarded-Proto`. A single value of `https` allows an HTTPS origin matching `Host` over an HTTP upstream connection. The server always ignores `X-Forwarded-Host`. Clients sharing one proxy address also share its write limit.

### Fly

`fly.toml` names the app `bndry` and uses region `iad`. Fly did not offer `ord` for new volumes, so the app and its volume `bndry_data` are both in `iad`. The volume mounts at `/app/data`, and `BNDRY_TRUST_PROXY=1` is set because Fly terminates TLS and forwards HTTP.

```bash
fly deploy --ha=false
fly status          # confirm exactly one Machine, even when stopped
curl -i https://bndry.dev/health
```

Keep exactly one Machine and leave horizontal autoscaling off. The idle minimum of zero lets the sole Machine stop and restart with its volume on demand, but it sets no upper limit, so check the Machine count after every deploy. Test a browser submission separately from the health check.

## License

The site and the guardrails are free to use. Package licenses are listed per package in the registry; every package listed is MIT.
