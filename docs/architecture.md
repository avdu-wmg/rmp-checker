# Architecture

```
 Operator browser                       Server (Kubernetes)
┌──────────────────────┐   HTTPS   ┌───────────────────────────────────┐
│ Web UI (Turbo)       │──────────▶│ app: FrankenPHP + Symfony         │
│                      │◀── SSE ───│   web UI, agent API, Mercure      │
├──────────────────────┤           │ worker: Messenger consumers       │
│ Agent extension      │── claim ─▶│   import XLSX, build result,      │
│ (side panel)         │◀─ task ───│   retention                       │
│        │             │── facts ─▶│                                   │
│        ▼             │           │ PostgreSQL   S3 bucket (MinIO)     │
│ rmp.mvs.gov.ua tab   │           └───────────────────────────────────┘
│ (user's own session) │
└──────────────────────┘
```

## Why a browser agent

The registry has no API and requires the operator's personal login. The
server therefore never talks to the registry and never holds registry
credentials. Requests are executed in the operator's logged-in browser,
exactly like the legacy extension, and remain attributable to that operator.

## Flow

1. Operator uploads an XLSX. The file goes to the bucket; an `ImportJobRows`
   message reads rows B–J, validates them and creates `job_row` records.
2. The operator's paired agent polls `POST /api/agent/claim`. The server locks
   the next row with `FOR UPDATE SKIP LOCKED` and leases it for 120 s.
3. The agent runs the registry lookups in the bound tab and submits facts.
4. The server computes column values, stores them, and pushes a Turbo Stream
   update through Mercure to the job page.
5. When every row is done, `BuildJobResult` copies the original workbook and
   writes the output cells in place (styles, formatting and other sheets
   untouched).
6. After `RETENTION_DAYS` the job, its rows and files are purged; audit
   events remain.

## Components

| Path                     | What |
|--------------------------|------|
| `server/`                | Symfony 7.3 application (PHP 8.4) |
| `agent/`                 | Chrome MV3 extension in TypeScript |
| `docker/frankenphp/`     | Container image |
| `deploy/helm/rmp-checker`| Helm chart |
| `legacy/`                | Original extension 4.3.16, kept for reference |
| `docs/`                  | This documentation |

## Data model

* `app_user` — operators and administrators, TOTP secret, activation token hash.
* `agent_device` — paired extension instances, token hash, last seen, version.
* `pairing_code` — one-time codes (hash only), 10 min TTL.
* `job` — uploaded file, status, counters, retention deadline.
* `job_row` — normalized input, validation notes, lease, facts, output.
* `audit_event` — append-only trail with ids only, no personal data.

## Job states

```
importing → queued → running → finalizing → completed
                 ↘      ↓  ↑         ↘
                  stopped / paused     failed
```

`paused` is entered automatically when an agent reports `AUTH_REQUIRED` or
`LAYOUT_CHANGED`; the operator resumes after fixing the cause.
