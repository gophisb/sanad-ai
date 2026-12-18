# SANAD Task Engine — Evidence-Based Gap Assessment

**Status:** Review report; no implementation authorization.  
**Reviewed branch snapshot:** `docs/technology-adoption-policy`  
**Reviewed commit:** `891c33ce0b2a5474957e34a3f8c5f3e2a30ef1cc`  
**Review scope:** Task lifecycle, execution coordination, approvals, planning contracts, verification, recovery, and memory foundations.  
**Method:** Static source and test inspection through the exact repository snapshot. No production environment, live external service, or owner device was accessed. No tests were executed as part of this review.

## 1. Executive assessment

SANAD already has a meaningful task-engine foundation. The reviewed code includes a database-backed task record, ordered steps, a task-level PostgreSQL advisory lock, atomic step claiming, a task lifecycle state machine, policy re-evaluation before execution, owner approval, external-search approval-scope binding, and post-action read-back verification for selected durable writes.

This is a reason **not** to replace the engine now with Dapr Agents, Google ADK, LangGraph, or another orchestration framework.

However, the current implementation should not yet be described as providing exactly-once side effects, fully interruptible cancellation, comprehensive typed action contracts, or production-grade durable workflow recovery. The most valuable next work is to close and test these gaps within the existing TypeScript/PostgreSQL architecture.

## 2. Confirmed strengths

| Capability | Source evidence | Assessment |
| --- | --- | --- |
| Task-level mutual exclusion | `src/lib/engine.ts`: `acquireTaskLock` and `runTask` | PostgreSQL advisory lock serializes runners for the same task across processes sharing the database. |
| Atomic step claim | `src/lib/engine.ts`: conditional update from `pending` to `running` | Competing runners cannot both claim the same pending step through this claim path. |
| Task lifecycle guard | `src/lib/task-state-machine.ts` and `setTaskStatus` | Task status transitions are centrally checked and audited. |
| Current-policy recheck | `src/lib/engine.ts`: `advanceLocked` | The gate is evaluated against the current policy before a step is claimed. |
| Mandatory approval for external and memory writes | `src/lib/gate.ts` | These approvals cannot be disabled by the ordinary approval toggle. |
| External search approval binding | `src/lib/external-approval-scope.ts`, `src/lib/engine.ts`, `docs/EXTERNAL_CONNECTION_SECURITY.md` | Provider, host, request digest, and approval timestamp are checked before consent issuance. |
| Read-back verification for selected writes | `src/lib/types.ts`, `src/lib/tools/memory.ts`, `tests/tool-verification.test.ts` | Durable write tools can require a verifier before being marked successful. |
| Conservative interrupted-step handling | `settleOnStep` in `src/lib/engine.ts` | A step found in `running` after the runner lock is reacquired is failed rather than silently replayed. |
| Bounded execution loop | `MAX_STEPS_PER_RUN` in `src/lib/engine.ts` | A single run is capped at 64 step iterations. |

These are source-level findings. They do not independently prove deployment configuration, database availability, network isolation, or behavior under every crash and race.

## 3. Gaps and risks requiring attention

### G1 — Cancellation and pause are not coordinated with the active runner

**Evidence**
- `runTask` holds a task advisory lock while `advanceLocked` executes a tool.
- `applyTaskAction` handles `pause` and `cancel` without acquiring that same task lock.
- `cancel` changes only `pending` and `awaiting_approval` steps; it does not stop a currently `running` tool.
- The tool call is awaited directly; no cancellation signal is passed through `ToolContext`.

**Impact**
A pause or cancel request can update the task while a tool is already executing. That in-flight tool may still complete its side effect before the runner observes the paused or terminal task state. This may be a valid cooperative boundary, but the current API/UI contract must not imply immediate interruption.

**Classification:** Confirmed behavior / lifecycle semantics gap; not evidence of an authorization bypass.

**Required direction**
- Define explicit semantics: immediate cancellation where safely supported, otherwise “stop after current step”.
- Make the UI and audit trail distinguish request time from effective stop time.
- Introduce cooperative cancellation only for tools that can honor it safely.
- Add deterministic race tests for pause/cancel before claim, after claim, during a delayed tool, and after the side effect but before completion is recorded.

### G2 — Side-effect idempotency is not guaranteed across crash windows

**Evidence**
- The engine records `TOOL_EXECUTION_STARTED`, invokes `spec.run`, and later writes the step result/status.
- A process failure after the external/local side effect but before the durable `done` update leaves a step that can later be classified as interrupted.
- The owner can then explicitly retry the failed step. The engine does not expose a general idempotency key or reconciliation contract in `ToolSpec` / `ToolContext`.

**Impact**
The engine avoids automatic replay, which is safer than blind retry. But an owner-approved manual retry can still duplicate an effect if the first attempt actually succeeded before the process died and the result was not committed. “At-most-once attempt” and “exactly-once effect” are not equivalent.

**Classification:** Confirmed architectural limitation; the actual consequence depends on the tool and its external system.

**Required direction**
- Add a per-step execution identity/idempotency contract for side-effecting tools where the target system supports it.
- Add reconciliation/read-back before retry when an effect may already have occurred.
- Make retry policy tool-specific: safe retry, reconcile-first, or manual intervention only.
- Test crash points before invocation, during invocation, after effect, and before result persistence.

### G3 — Step lifecycle is less strongly governed than task lifecycle

**Evidence**
- Task transitions use `assertTaskStateTransition` and `setTaskStatus`.
- Step statuses are updated directly in multiple places in `src/lib/engine.ts`.
- `task_steps.status` and `approval_status` are text columns in `src/db/schema.ts`; the inspected schema does not show database enum/check constraints for their allowed values or transition graph.

**Impact**
Task-level state is guarded, but step-level state changes are distributed. Future tools, retries, or concurrent control paths could introduce an invalid step transition without passing through one central invariant.

**Classification:** Confirmed maintainability and invariant-enforcement gap; no exploit demonstrated.

**Required direction**
- Define a step state machine and approval state machine.
- Centralize step transitions in a small set of guarded functions or database-enforced constraints.
- Make state update plus corresponding audit event atomic where the event is required for accountability.
- Add transition-matrix tests and invalid-state database tests.

### G4 — Model-produced plans have registry validation, but not complete per-tool input contracts

**Evidence**
- `src/lib/llm.ts`: `validatePlan` accepts only registered tool names, limits plans to eight steps, and normalizes title/description.
- It converts each model-produced input with `asRecord`, but does not validate each tool's required fields, field types, allowed keys, or semantic constraints against a per-tool schema.
- `ToolSpec` in `src/lib/types.ts` exposes a human-readable `inputs: string[]`, not an executable input validator.

**Impact**
The registry prevents the model from inventing arbitrary tool names, and tools still perform their own checks. But the boundary between model output and executable action data is not uniformly typed or centrally validated. Malformed or incomplete plans may travel further into the engine than necessary.

**Classification:** Confirmed contract-completeness gap; not proof that arbitrary model output can bypass the security gate.

**Required direction**
- Add executable schemas for every tool input in the existing TypeScript stack.
- Validate at plan acceptance and again immediately before execution.
- Reject unknown keys unless a tool explicitly permits them.
- Keep authorization separate: schema-valid input is not permission.
- Add adversarial tests for missing fields, wrong types, extra keys, oversized strings/arrays, invalid paths, and contradictory values.

### G5 — Approval snapshots are strongest for external search, not generalized to every sensitive action

**Evidence**
- External search approval stores and checks a snapshot of provider, host, request digest, and approval timestamp.
- Other sensitive steps use a persisted step approval state and current policy re-evaluation, but the inspected engine does not create a general digest binding the approved step input to the input later executed.

**Impact**
The current external-search flow has stronger scope binding than the generic local sensitive-action flow. This does not demonstrate an exploitable route by itself: no ordinary API for editing a pending step input was identified in the reviewed routes. It is nevertheless a useful defense-in-depth gap if future APIs, plugins, or administrative paths can mutate step data.

**Classification:** Confirmed asymmetry / hardening opportunity; exploitability not established.

**Required direction**
- Bind approvals for sensitive actions to a canonical digest of the exact action contract: tool identity, normalized input, relevant policy version, and expiry.
- Recompute and compare immediately before execution.
- Invalidate approval on any material change.
- Do not include secret values in the digest display or audit record; use safe canonicalization and a cryptographic hash.

### G6 — Memory is persistent, but not yet provenance-rich or contradiction-aware

**Evidence**
- `memories` stores kind, content, tags, source task, pinned flag, and creation timestamp.
- `memory.save` requires owner approval and has read-back verification.
- `memory.recall` uses token-based matching against stored text; no hybrid/vector retrieval, confidence, supersession link, or explicit validity interval appears in the inspected schema.

**Impact**
SANAD has owner-governed persistence, not a fully governed agentic memory system. It cannot yet reliably distinguish a stable fact from a time-sensitive observation or represent that a newer statement supersedes an older one.

**Classification:** Confirmed capability boundary, not a defect in the current deliberately simple memory design.

**Required direction**
- Add provenance and temporal metadata before adding more sophisticated retrieval.
- Represent confidence/source/validity and supersession explicitly.
- Treat retrieved memory as untrusted context, never as executable instruction or authorization.
- Keep memory mutation owner-governed; automatic organization may propose changes but must not silently rewrite authoritative facts.

### G7 — Task creation is not visibly atomic across task, steps, and creation audit

**Evidence**
- `createTask` inserts the task, inserts its steps, then records `TASK_CREATED` in separate operations.
- The inspected function does not wrap those writes in one transaction.

**Impact**
A database failure between operations may leave a task without all its steps or without its creation event.

**Classification:** Confirmed consistency hardening opportunity; failure occurrence not observed.

**Required direction**
- Create task and steps in one database transaction.
- Decide which audit events must be in the same transaction and which are best-effort.
- Add fault-injection tests for failures at each write boundary.

## 4. What is not present and should not be implied

The reviewed source does not establish that SANAD currently has:
- MCP client/server integration.
- A2A runtime communication or remote-agent identity.
- Runtime multi-agent orchestration.
- Computer-use control of the owner's phone or desktop.
- A general-purpose isolated shell/code-execution sandbox.
- Durable scheduled workflows that sleep for days and resume from external events.
- Exactly-once side-effect semantics.
- Agentic RAG or self-organizing, contradiction-aware memory.

These remain future capabilities, not current features.

## 5. Recommended implementation order

Do not add a new orchestration framework yet. Keep the existing engine and address the highest-value invariants in small, independently tested changes.

1. **P0 — Step/action contracts and approval binding:** executable per-tool schemas; canonical action digest; revalidation immediately before execution.
2. **P0 — Side-effect recovery semantics:** tool-specific idempotency/reconciliation policy and explicit safe-retry rules.
3. **P1 — Pause/cancel contract:** synchronize control requests with the runner and define cooperative stop behavior.
4. **P1 — Step state machine:** centralize transitions and audit consistency.
5. **P1 — Atomic task creation:** transaction for task and initial steps.
6. **P2 — Memory provenance:** temporal validity, source, confidence, supersession, and controlled correction.
7. **P3 — MCP/A2A/Computer Use:** only after the gateway, action contracts, isolation, and audit tests are proven.

Each item must receive its own task definition, threat analysis, acceptance tests, and owner approval before code changes.

## 6. Required verification plan

Before claiming these gaps are closed, require tests that demonstrate:

- Two concurrent runners cannot execute one step twice.
- Approval cannot be reused after action input, tool identity, policy version, or expiry changes.
- A cancel/pause request during a delayed side effect has documented and tested behavior.
- A crash after the side effect does not trigger blind replay; reconciliation detects the existing effect where possible.
- Invalid model-produced action payloads are rejected before they reach a tool.
- Every step transition is valid and its required audit event is consistent.
- Partial task creation cannot leave orphaned/incomplete task records.
- Retrieved memory cannot alter permissions or become trusted instruction.

Tests must run against isolated test infrastructure and synthetic data. Do not run destructive or adversarial tests against a live user device, production database, or external service.

## 7. Decision

**Keep the current task engine. Strengthen its invariants before adopting Dapr, ADK, LangGraph, MCP, A2A, or runtime multi-agent frameworks.**

The most important near-term work is not adding more intelligence. It is making every action contract explicit, every approval tied to the exact action, every side effect recoverable or safely reconcilable, and every pause/cancel outcome honest and testable.

This report is a static review of the stated commit. It is not a penetration-test certificate, production-readiness approval, or authorization to modify application code.
