# External Connection Security

## Scope

All server-side HTTP integrations in the application must use `src/lib/egress.ts`.
Browser requests to same-origin `/api/*` routes are application traffic, not third-party egress. The PostgreSQL connection is an infrastructure dependency and is governed separately by database network controls.

## Default-deny controls

- `internet.enabled` must be true for any third-party HTTP request.
- `cloud_model.enabled` must also be true for hosted-model planning.
- Both internet and hosted-model capabilities default to disabled on a fresh installation.
- Every external-risk task step requires an owner approval, regardless of the configurable approval toggle.
- Hosted-model planning requires a separate confirmation action in the console. The authenticated route checks that the provider, model and host still match live configuration, then issues a short-lived server-side token.
- Search consent is issued only by the task engine after it verifies the step has a persisted owner approval (`approvalStatus=granted` and `approvedAt`).

## Destination and transport controls

The gateway allows only HTTPS and exact provider hosts:

- Hosted models: `api.openai.com`, `openrouter.ai`, `api.groq.com`, `api.anthropic.com`, `generativelanguage.googleapis.com`.
- Search: `api.tavily.com`, `api.search.brave.com`, `google.serper.dev`.

Custom endpoints, non-default ports, URL-embedded credentials and unlisted hosts are rejected. Redirects are rejected rather than followed. Request bodies are limited to 256 KiB; response bodies are limited to 2 MiB; requests have a bounded timeout.

## Data disclosure

- Hosted-model planning sends the owner command, system planning instructions, tool catalog and workspace file names. It does not send workspace file contents.
- Web search sends the search query to the configured search provider. The provider name and host plus the query are shown in the pending approval step.
- API keys are sent only in request headers and are never written to audit details.

## Audit

A random 256-bit consent token is issued for 60 seconds and stored by its SHA-256 digest in the existing settings table; the raw token is never persisted. Its scope binds purpose, provider, model (when applicable), exact destination host and a SHA-256 fingerprint of the exact outbound request. The gateway recomputes that fingerprint immediately before network I/O from the full URL (including query), HTTP method, normalized header names and exact serialized body. Secret header values are excluded from the fingerprint and are never logged. Any change to the URL, method, header names or body is rejected before the token is consumed or data is sent. After the gateway verifies that the actual request fingerprint matches the approved fingerprint, it atomically deletes the stored token before network I/O, so replay and concurrent reuse fail. A mismatch between the actual request and its approved fingerprint is rejected before token consumption; a mismatch discovered inside the stored token scope consumes the token and is denied. No new table or dependency is introduced.

Strict audit records cover consent issuance, consumption/rejection, connection start, completion and failure. They contain provider/host and safe metadata, never the token, API keys or raw request content. If a strict audit write fails, the gateway does not send the request.

## Operational verification still required

This code-level gateway does not replace deployment-level egress firewall rules, DNS controls, TLS trust, secret management, database network restrictions or production review. CI must pass typecheck, lint, tests and build before merge. Do not merge while any check is failing or pending.
