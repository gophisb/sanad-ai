# External Connection Security

## Scope

All server-side HTTP integrations in the application must use `src/lib/egress.ts`.
Browser requests to same-origin `/api/*` routes are application traffic, not third-party egress. The PostgreSQL connection is an infrastructure dependency and is governed separately by database network controls.

## Default-deny controls

- `internet.enabled` must be true for any third-party HTTP request.
- `cloud_model.enabled` must also be true for hosted-model planning.
- Both internet and hosted-model capabilities default to disabled on a fresh installation.
- Every external-risk task step requires an owner approval, regardless of the configurable approval toggle.
- Hosted-model planning requires a separate confirmation action in the console. The console displays provider, model, host, endpoint path, HTTP method and authentication-header name. The authenticated route checks all of those values against live request construction before issuing a short-lived server-side token.
- Search consent is issued only by the task engine after it verifies the step has a persisted owner approval (`approvalStatus=granted` and `approvedAt`).

## Destination and transport controls

The gateway allows only HTTPS and binds each provider identity to its exact host, API path and HTTP method:

- Hosted models: OpenAI → `api.openai.com`; OpenRouter → `openrouter.ai`; Groq → `api.groq.com`; Anthropic → `api.anthropic.com`; Gemini → `generativelanguage.googleapis.com`.
- Search: Tavily → `api.tavily.com`; Brave → `api.search.brave.com`; Serper → `google.serper.dev`.

A provider cannot send its credential to another provider's otherwise-allowed host or to an unrelated API path on its own host. Custom endpoints, non-default ports, URL-embedded credentials, unexpected HTTP methods and unlisted hosts are rejected. Redirects are rejected rather than followed. Request bodies are limited to 256 KiB; response bodies are limited to 2 MiB; requests have a bounded timeout.

## Data disclosure

- Hosted-model planning sends the owner command, system planning instructions, tool catalog and workspace file names. It does not send workspace file contents.
- Web search sends the search query to the configured search provider. The provider name and host plus the query are shown in the pending approval step.
- API keys are sent only in request headers. The pending hosted-model confirmation names the authentication header (for example, `authorization` or `x-api-key`) and states that the key will be sent without revealing its value. Keys are never written to audit details.

## Audit

A random 256-bit consent token is issued for 60 seconds and stored by its SHA-256 digest in the existing settings table; the raw token is never persisted. Its scope binds purpose, provider, model (when applicable), exact destination host and a SHA-256 fingerprint of the exact outbound request. The gateway recomputes that fingerprint immediately before network I/O from the full URL (including query), HTTP method, normalized header names and exact serialized body. Secret header values are excluded from the fingerprint and are never logged. Any change to the URL, method, header names or body is rejected before the token is consumed or data is sent. After the gateway verifies that the actual request fingerprint matches the approved fingerprint, it atomically deletes the stored token before network I/O, so replay and concurrent reuse fail. A mismatch between the actual request and its approved fingerprint is rejected before token consumption; a mismatch discovered inside the stored token scope consumes the token and is denied. No new table or dependency is introduced.

Strict audit records cover consent issuance, consumption/rejection, connection start, completion and failure. They contain provider/host and safe metadata, never the token, API keys or raw request content. If a strict audit write fails, the gateway does not send the request.

## Search approval scope binding

For `web.search`, the pending approval view resolves the configured provider identity and exact destination host on the server and displays them with the query and result limit. The approval request returns the displayed provider and host as expected values; the server compares them with its current provider configuration and independently computes the exact outbound request digest. A successful owner approval records a snapshot containing provider ID, destination host, request digest and the approval timestamp in the strict audit event. Immediately before issuing the egress consent token, the engine compares the current provider, host, request digest and persisted approval timestamp with that snapshot. Any missing or changed value fails the step closed; the old approval is not reused. The snapshot contains no API-key value or authentication header value.

Unit tests cover exact-scope acceptance and rejection when provider, host, request digest or approval timestamp changes, as well as missing scope data. These tests validate the scope matcher; CI remains responsible for typecheck, lint, the complete test suite and build.

## Network-boundary limitations and operational verification

The exact-host check is an application-layer hostname allowlist, not DNS pinning. This implementation does not resolve and pin destination IPs, and it cannot guarantee protection against DNS rebinding or a compromised resolver. It also does not independently verify whether the deployment injects a custom fetch dispatcher or outbound proxy. Do not describe these risks as solved by the application gateway.

Production must add and verify deployment-level egress controls: allow outbound connections only to the approved provider services (preferably through a controlled egress proxy/firewall), deny loopback, private, link-local and cloud-metadata address ranges at the network boundary, use trusted DNS and TLS validation, and explicitly review proxy environment variables and any global fetch dispatcher. Database access must remain separately restricted.

CI must pass typecheck, lint, tests and build before merge. Do not merge while any check is failing or pending.
