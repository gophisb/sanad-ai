# Microsoft Agent Governance Toolkit integration

## Status

Pilot integration on branch `feat/agt-governance-pilot-2026-12-25`. This is not a production approval and has not been merged to `main`.

Pinned SDK: `@microsoft/agent-governance-sdk@5.0.0` (MIT, public preview).

## Boundary

AGT is introduced as a second, independent tool-action allowlist. It verifies that the requested SANAD tool is registered as a permitted action. Unknown actions fail closed.

SANAD's existing `evaluateGate` remains authoritative for:
- owner-controlled policy stored in PostgreSQL;
- enabled/disabled policy sections;
- per-tool scope checks;
- owner approval requirements;
- fail-safe behavior.

An AGT allow decision never grants owner approval and never overrides a SANAD deny.

## Why the first integration is intentionally narrow

SANAD already has a durable PostgreSQL audit trail and owner-approved policy lifecycle. AGT's TypeScript SDK also offers identity, trust and hash-chain audit components, but replacing SANAD's persisted identity or audit storage without a persistence and key-management design would create duplicate or ephemeral security state.

Therefore this pilot uses AGT's `PolicyEngine` for an independent allowlist only. Identity, trust scoring, framework adapters, and AGT's in-memory audit logger are not enabled in this first slice.

## Tool registration contract

Every tool in `src/lib/tools/index.ts` must have a corresponding `sanad.tool.<tool-name>` action in `src/lib/agt-governance.ts`. The AGT test verifies complete coverage. New tools must be added to both registries before they can execute.

## Runtime boundary

The SDK is server-side only and is externalized by Next.js. Do not import it from client components or browser bundles.

## Required validation before merge

1. Run `npm install` to regenerate `package-lock.json` for the pinned SDK.
2. Run `npm run typecheck`.
3. Run `npm test`.
4. Run `npm run lint`.
5. Run `npm run build`.
6. Verify that an unregistered action is denied and that an AGT allow cannot override a disabled SANAD policy section.
7. Review the complete diff and dependency audit.

Until all checks pass, keep this branch as a pilot and do not merge it to `main`.
