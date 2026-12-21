# Security and personal data

The application processes personal data of missing persons, DNA sample owners
and criminal proceedings numbers. Defaults are chosen accordingly.

## Access

* No self-registration. Administrators create accounts; the user receives a
  one-time activation link (72 h) and sets a password of at least 12 characters
  (checked against known breaches).
* TOTP two-factor authentication is mandatory for everyone.
* Login throttling: 5 attempts per 15 minutes.
* Operators see only their own jobs. Administrators see all jobs, users and
  the audit log, but cannot run other users' jobs.

## Agents

* Pairing codes are one-time, 10-minute, stored as hashes, rate limited.
* Agent tokens are random 256-bit values, stored as SHA-256 hashes, revocable.
* An agent only receives rows of its owner's jobs.
* The extension's content script only fetches allow-listed registry paths
  (`/evg/`, `/register/missing/`, `/dndekc/`).

## Storage

* Files live in a private bucket; use server-side encryption at the storage
  layer. Database volumes should be encrypted at rest.
* Raw registry HTML is never stored; only the facts listed in `agent-api.md`.
* Everything except the audit trail is deleted after `RETENTION_DAYS` (30).

## Audit

`audit_event` records logins, failed logins, user changes, uploads, starts,
stops, downloads, deletions, agent pairing/revocation and per-row processing
(row number only). It never contains names or dates of birth.

## Operations

* Containers run as non-root with a read-only root filesystem.
* NetworkPolicies in the Helm chart restrict pod-to-pod traffic.
* Secrets come from Kubernetes Secrets (`existingSecret`), never from values.
