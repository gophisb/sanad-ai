# SANAD — SASM Adoption Decisions

- Document ID: SANAD-SASM-DEC-001
- Version: 1.0.0
- Status: PARTIAL IMPLEMENTATION — feature branch only
- Source proposal: SANAD Agent State Machine (SASM v1.0)
- Governing architecture: `docs/SANAD_GEA_CONSTITUTION.md`

## 1. Decision

SASM is accepted as a source of engineering ideas, not as a drop-in runtime. Sanad will not import the single-file Python machine or create a second execution and authorization engine.

The existing TypeScript task engine, security gate, owner approval path, PostgreSQL persistence and audit trail remain authoritative.

## 2. Adopted and implemented

### 2.1 Explicit task lifecycle state machine

Implemented in `src/lib/task-state-machine.ts` and integrated into `src/lib/engine.ts`.

- Defines the persisted task states and allowed transitions.
- Rejects unknown states and illegal transitions.
- Prevents reopening terminal `done` and `cancelled` tasks.
- Keeps retry, pause, resume, approval, block and cancellation transitions explicit.
- Uses a PostgreSQL row lock and a transaction for the state change and its `TASK_STATE_TRANSITION` audit event.
- Does not authorize tools or replace the central security gate.

### 2.2 Post-action read-back verification

Implemented through the `ToolSpec` verification contract and the task engine.

The engine now requires read-back verification for these durable writes before marking the step successful:

- `memory.save`: re-reads the saved memory and checks task ownership/source and content hash.
- `report.create`: re-reads the report and checks task association and content hash.
- `file.write`: re-reads the file through the allowed scope and checks its SHA-256 hash.

Verification start and result are audited. A missing verifier, failed read-back or mismatched hash prevents the step from being recorded as successful.

**Boundary:** this is deterministic post-action read-back verification, not a separate AI reviewer, not proof against a compromised database/host, and not a guarantee that every semantic property of an output is correct.

### 2.3 Separate memory read authorization

Implemented on this branch:

- `memory_read` is separate from `memory_write`.
- The central gate evaluates the read section independently.
- The recall tool checks that memory reading is enabled as defense in depth.
- The owner policy editor exposes the read switch and approval setting.
- Gate tests cover disabled, approval-required and owner-configured allow cases.

This does not complete Shadow Memory provenance, trust, retention, quarantine or correction controls.

## 3. Concepts retained as design constraints

The seven cognitive gates are useful as a checklist for agent behavior, but they are not seven new permission authorities. Their useful concerns map to existing or planned Sanad capabilities:

| SASM concern | Sanad treatment |
|---|---|
| Persistent state | PostgreSQL task lifecycle and durable evidence |
| Experience confidence | Future calibrated evaluation; model confidence alone is not evidence |
| Talker/reasoner mode | Planning/execution separation; mode never grants authority |
| Predictive coding | A possible quality signal, not a security permission |
| Active memory | Shadow Memory with provenance and trust labels |
| Self-direction | Propose bounded improvements; never self-approve or self-deploy |
| Meta-cognition | Deterministic checks and later independent review |

## 4. Deferred until prerequisites are proven

### 4.1 Hash-chained and signed evidence capsules

Deferred. Sanad already has a database-level append-only audit trail. Adding a separate in-memory hash chain would create a second evidence source and could be mistaken for tamper-proof storage.

A future design must define canonical serialization, key custody, rotation, signing, verification, transaction boundaries, export format and an external trust anchor. A hash chain alone detects some changes; it does not prevent a privileged attacker from rewriting the entire chain.

### 4.2 Failure-to-adapter promotion

Deferred. No automatic promotion of failures into reusable executable rules.

Before this can be considered, Shadow Memory needs provenance, trust classification, quarantine, owner correction and replayable tests. A proposed adapter must be tested against a regression corpus, reviewed, and explicitly approved before activation. It must never alter policy or permissions.

### 4.3 Independent AI reviewer

Deferred. A second model call is not automatically independent. Independence requires a separate trust boundary, constrained read-only evidence access, explicit reviewer criteria, no shared approval authority, and tests against correlated errors and prompt injection.

### 4.4 Predictive/confidence thresholds

Deferred as control logic. Thresholds such as 0.3, 0.4 or 0.7 in the proposal are illustrative constants, not calibrated probabilities. They must not trigger security approvals or irreversible actions until evaluated against measured task-specific data.

## 5. Explicitly not adopted

- A second Python runtime that competes with the TypeScript task engine.
- A second policy engine that can disagree with `evaluateGate()`.
- Tool execution directly from a state transition without the existing gate and owner approval flow.
- Treating an event named `TOOL_APPROVED` as proof of owner approval.
- Calling the final hash of a hash chain a Merkle root.
- Calling an in-memory log append-only or tamper-proof against host/database administrators.
- Automatic self-modification, self-approval, self-deployment or policy mutation.

## 6. Security invariants

1. A task state transition never grants a tool permission.
2. The security gate remains the sole tool authorization decision point.
3. Owner approval remains a separate, authenticated decision.
4. External network requests remain behind the central egress gateway and request-scoped consent.
5. Memory is data, not instruction or authority.
6. Verification failure is not success; ambiguous outcomes fail closed and remain reviewable.
7. All changes remain on `feat/secure-internet-gateway` until the owner explicitly authorizes integration.

## 7. Acceptance status

The task state machine and the first three post-action read-back verifiers passed the complete GitHub Actions workflow (TypeScript, ESLint, Vitest and production build) on the feature branch. The separate `memory_read` policy, recall-tool defense-in-depth check, owner policy editor and gate tests also passed their complete workflow.

The GEA cross-reference and this decision record were committed after those code checks; their documentation-triggered workflows are tracked separately. No production deployment, main-branch merge, or pull request is implied by this document.
