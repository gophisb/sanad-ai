# SANAD Tool Contracts and Action-Bound Approval

**Status:** Implemented on an isolated review branch; not merged.  
**Implementation branch:** `review/task-engine-gap-assessment`  
**Baseline review:** `docs/TASK_ENGINE_GAP_ASSESSMENT.md`  
**Scope:** First implementation batch for P0 action contracts and approval binding.

## 1. What changed

### 1.1 Executable input contracts

`src/lib/tool-input-contracts.ts` defines a runtime contract for every registered tool.

The validator rejects:
- Unknown tool names or unknown input keys.
- Missing required values.
- Wrong value types, non-integer numeric limits, and out-of-range values.
- Oversized strings or arrays.
- Unknown memory categories.

Model-produced plans are rejected as a whole if a step is unknown, malformed, or violates its tool contract. The planner no longer silently drops unknown steps or truncates an oversized plan into a different request. The local planner's representative outputs are tested against the same contracts.

The tool registry remains the authority for tool identity and risk. Input validity is not authorization: the policy gate still decides whether an action is allowed or requires owner approval.

### 1.2 Materialize context-derived action data before approval

Some tools previously derived side-effect data from prior step results at execution time. That meant the visible input could omit the actual content that would be written.

The `ToolSpec.prepareInput` contract now lets a tool resolve such data before the policy gate:
- `report.create` materializes its complete Markdown document from completed step results.
- `file.write` materializes the exact file content, including the previous report when no explicit content was supplied.

The engine validates and persists the prepared input in `task_steps.input` before displaying an approval request. The same persisted input is later passed to the tool. Preparation failure or invalid prepared data fails closed before execution.

### 1.3 Action-bound owner approval

`src/lib/action-approval-scope.ts` creates a SHA-256 digest over a canonical representation of:
- Task ID and step ID.
- Registered tool name.
- The complete prepared input.
- Current security-policy version.
- Approval timestamp and expiry.

The approval snapshot stored in the append-only `APPROVAL_GRANTED` event contains the digest and non-secret metadata only; it does not copy the action input into the audit event.

A separate stable action-preview digest is returned with each awaiting-approval step. The client sends that digest with the owner's decision. For external search, the provider and exact host shown in the preview are included too. Inside the row-locked approval transaction, the server recomputes the digest from the current persisted input, destination, and policy version and rejects a stale preview. This closes the gap between what the owner saw and what the server is about to approve.

Approval expires after 15 minutes. The persisted step approval timestamp must match the timestamp in the snapshot.

The existing external-search approval remains in place as an additional check for provider, host, request digest, and approval timestamp.

### 1.4 Revalidation immediately before execution

After the step is claimed, and immediately before tool invocation, the engine:
1. Re-reads the claimed step and current policy.
2. Revalidates the exact persisted input against the tool contract.
3. Re-evaluates the security gate.
4. Verifies the action digest, policy version, approval timestamp, and expiry whenever approval is required or recorded.
5. Passes that same freshly read input to both `run` and post-action `verify`.

A mismatch fails closed, clears the step's usable approval state, records a critical audit event, and requires a new approval/retry path. External search additionally revalidates its destination and request scope before issuing external consent.

### 1.5 Owner-facing preview

For non-web approvals, `TaskPanel` displays the prepared action input before the owner can approve it. External search retains its dedicated provider/host/query preview.

This makes the owner-facing approval correspond to the materialized action rather than only a step title or a partial description.

## 2. Verification added

New or expanded tests cover:
- Contract coverage for every registered tool.
- Unknown keys, missing fields, invalid types, invalid ranges, and memory-kind allowlisting.
- Rejection of invalid model plans and acceptance of valid registry-backed plans.
- Representative local planner outputs against executable contracts.
- Canonical digest stability independent of object-key order.
- Rejection when tool, task, step, input, policy version, expiry, or persisted approval timestamp changes.
- Creation of action snapshots through the owner approval path, matching the digest shown with the approval preview.
- Rejection of a stale UI preview when persisted action input changes before the owner clicks approve.
- Rejection before side effects when an approved memory-write input is changed.
- Materialization of report and file content before the file-write approval is shown.

## 3. Security boundaries and limitations

- The digest binds the application-level approval to the exact action data. It is **not** a digital signature and does not protect against a database superuser or an attacker who can rewrite both the audit record and task data.
- The append-only audit guard and database role separation remain important parts of the trust boundary.
- Schema validation does not replace semantic checks inside tools, filesystem path scoping, the policy gate, or post-action verification.
- A matching approval digest does not provide universal exactly-once side-effect semantics. The existing local write tools now have tool-specific retry reconciliation; see `docs/SIDE_EFFECT_IDEMPOTENCY_AND_RECOVERY.md` for its exact scope and limits.
- The 15-minute approval lifetime is an explicit initial policy choice and should be reviewed with real workflow behavior before wider release.
- No MCP, A2A, Dapr, ADK, computer-use runtime, third-party package, or standalone SQL migration file was added. A later, separate recovery batch added nullable idempotency columns and unique indexes to the Drizzle schema; apply them with `drizzle-kit push` before any deployment.

## 4. Change boundaries

This batch addresses only the first implementation item: executable tool contracts, action-bound approval, materialized action previews, and immediate pre-execution revalidation.

It does not implement the remaining task-engine gaps:
- Coordinated pause/cancel semantics.
- A dedicated step state machine.
- Atomic task creation.
- Provenance-rich memory.

No merge to `main`, deployment, production database operation, or owner-device test is included.
