# Agent API

HTTP contract between the server and the browser agent (Chrome extension).
All endpoints live under `/api/agent/`, accept and return JSON, and require
the header `X-Agent-Version: <semver>`. Agents older than `AGENT_MIN_VERSION`
receive `426 Upgrade Required`.

Except for pairing, requests carry `Authorization: Bearer <token>`.
The server stores only the SHA-256 hash of the token.

## Pairing

`POST /api/agent/pair` (rate limited: 10 attempts per IP per 15 minutes)

```json
{ "code": "K7QF-2MXD", "deviceName": "Chrome — робоче місце 12" }
```

`201`:

```json
{ "token": "…", "agentId": "0193…", "user": "Тестова Марія" }
```

`400 invalid_code` — unknown, used or expired code (codes live 10 minutes).

## Revoking (unpairing)

`POST /api/agent/revoke` — the agent gives up its own token, e.g. when the
user presses «Від'єднати» in the side panel. No body.

* `204` — the token is revoked; every further request with it gets `401`.
  An `AgentRevoked` audit event is written (`context.by = "agent"`).
* `401` — the token is unknown or already revoked; the agent treats this as
  success.

This endpoint is exempt from the `X-Agent-Version` check, so an outdated
agent can still unpair. The agent forgets the token locally even if the
server cannot be reached; operators can revoke a device on the «Агенти» page.

## Claiming work

`POST /api/agent/claim`

* `204` — nothing to do; poll again in 5–15 s (with jitter).
* `200`:

```json
{
  "taskId": "0193…",
  "jobId": "0193…",
  "rowNumber": 17,
  "leaseUntil": "2026-12-21T15:04:05+02:00",
  "delayMs": 300,
  "input": {
    "kp": "12024000000000001",
    "missing": { "lastName": "…", "firstName": "…", "middleName": "…", "birthday": "01.02.1980" },
    "owner":   { "lastName": "…", "firstName": "…", "middleName": "…" }
  }
}
```

`missing` / `owner` are `null` when the spreadsheet row lacks complete data
for that lookup. `birthday` is already normalized to `DD.MM.YYYY`.

Only rows of jobs owned by the agent's user are handed out, so every registry
query runs under the account of the person who uploaded the file.

The lease lasts 120 s. Send a heartbeat for long rows; an expired lease puts
the row back in the queue (counts as an attempt, 3 attempts max).

`delayMs` is the pause the agent must keep after finishing the row.

## Heartbeat

`POST /api/agent/tasks/{taskId}/heartbeat` → `200 { "leaseUntil": "…" }` or
`409 lease_lost` (stop working on the row).

## Result

`POST /api/agent/tasks/{taskId}/result`

```json
{
  "facts": {
    "evg": { "status": "ok", "exactMatchFound": false },
    "missingRegister": {
      "status": "ok",
      "recordFound": true,
      "ambiguous": false,
      "candidateCount": 1,
      "fallbackUsed": true,
      "questionnaireFound": false,
      "relativesChecked": true,
      "relativesCount": 2
    },
    "dndekc": {
      "status": "ok",
      "candidates": [
        {
          "cardNumber": "…", "erdr": "…",
          "lastName": "…", "firstName": "…", "middleName": "…",
          "hasMatch": true, "iconCard": true, "rowArchived": false, "archived": false
        }
      ]
    }
  }
}
```

`status` is one of `ok`, `skipped` (lookup not performed) or `http_error`
(then `httpStatus` is set). The agent reports **facts only**; the server turns
them into column values (see [business-rules.md](business-rules.md)), so rule
changes do not require an extension update.

Pipeline the agent must follow for each task:

1. `missing != null` → ЄВГ lookup.
2. ЄВГ `exactMatchFound == false` → Реєстр зниклих lookup (card → `АНКЕТА_` file → `relative/` tab).
3. `owner != null` → ДНДЕКЦ lookup with paging and the archive split
   (`is_archive=True` / `False`).

## Failure

`POST /api/agent/tasks/{taskId}/failure`

```json
{ "code": "AUTH_REQUIRED", "message": "redirected to /auth/" }
```

| code             | server reaction                                                |
|------------------|----------------------------------------------------------------|
| `AUTH_REQUIRED`  | row requeued, job **paused** until the operator resumes it      |
| `LAYOUT_CHANGED` | row requeued, job **paused**; bump `AGENT_MIN_VERSION` after fix |
| `NETWORK`        | attempt counted; row retried, failed after 3 attempts           |
| `UNKNOWN`        | same as `NETWORK`                                               |

Per-source HTTP errors (e.g. ЄВГ returned 500) are **not** failures: report
them inside `facts` with `status: "http_error"` so the row still completes,
as the legacy extension did.
