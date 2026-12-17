# External Connection Security

## Scope

All server-side HTTP integrations in the application must use `src/lib/egress.ts`.
Browser requests to same-origin `/api/*` routes are application traffic, not third-party egress. The PostgreSQL connection is an infrastructure dependency and is governed separately by database network controls.

## Default-deny controls

- `internet.enabled` must be true for any third-party HTTP request.
- `cloud_model.enabled` must also be true for hosted-model planning.
- Both internet and hosted-model capabilities default to disabled on a fresh installation.
- Every external-risk task step requires an owner approval, regardless of the configurable approval toggle.
- Hosted-model planning requires a one-shot owner action in the console. The server checks that the approved provider, model and host still match the live configuration before sending data.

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

A strict audit intent record is written before the outbound request. Completion or failure is recorded afterward. If the strict audit write fails, the gateway does not send the request.

## Operational verification still required

This code-level gateway does not replace deployment-level egress firewall rules, DNS controls, TLS trust, secret management, database network restrictions or production review. CI must pass typecheck, lint, tests and build before merge. Do not merge while any check is failing or pending.
