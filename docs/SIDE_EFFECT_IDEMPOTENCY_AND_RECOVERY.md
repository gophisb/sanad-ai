# SANAD Side-Effect Idempotency and Recovery

**Status:** Implemented on an isolated review branch; not merged or deployed.  
**Branch:** `review/task-engine-gap-assessment`  
**Scope:** Recovery for the existing durable local write tools only: `memory.save`, `report.create`, and `file.write`.

## 1. Execution identity

The engine derives a stable execution key for each persisted task step:

`sanad:v1:<taskId>:<stepId>`

The key is deliberately stable across retries. A SHA-256 fingerprint is calculated from the registered tool name and canonicalized, validated input. Object-key ordering does not affect the fingerprint.

The stable key answers “which logical step is this?” The fingerprint answers “is this retry still the exact same action?” If the owner changes the action input after a previous effect may have occurred, the same key with a different fingerprint is treated as a conflict, not as permission to create a second effect.

The raw input is not copied into the idempotency audit metadata.

## 2. Tool-specific recovery behavior

### `memory.save` and `report.create`

Both tables now have nullable `idempotency_key` and `action_fingerprint` columns. A unique index on the idempotency key prevents a second row for the same task step.

- The first execution inserts the record with the stable key and action fingerprint.
- On a retry, the tool looks up that key before attempting another insert.
- A matching key, fingerprint, and task source returns the existing durable record as the recovered result.
- A matching key with a different fingerprint or source fails closed and does not create a second record.
- The insert path also uses conflict-do-nothing followed by a read-back, so a uniqueness race cannot silently create a duplicate.

Nullable keys preserve compatibility with records created outside the task engine.

### `file.write`

On retry, the tool re-resolves the path under the current allowed-directory policy and reads the existing target without modifying it.

- If the file is absent, reconciliation returns “no prior effect observed” and the normal write may proceed.
- If the existing regular file has the exact expected content hash, the tool returns a recovered success and skips the write.
- If the target exists with different content, is not a regular file, or cannot be safely read, the retry fails closed. It does not overwrite the target.

This is state reconciliation, not proof of historical causality: an already-existing file with identical content is accepted as the desired final state.

## 3. Engine retry protocol

The step attempt counter is preserved when the owner retries a failed step. After the step is claimed again:

1. The engine revalidates the persisted action and current policy as before.
2. It derives the same execution key and current action fingerprint.
3. For tools declaring `retrySafety: "reconcile_first"`, the engine invokes their reconciliation contract before invoking the side-effecting `run`.
4. A confirmed prior effect is fed through the normal post-action verifier and then recorded as done.
5. A conflict is recorded as failure; the tool is not invoked.
6. If no prior effect is observable, the original action may execute using the same execution identity.
7. Tools declaring `manual_only` cannot be replayed on retry. Read-only tools retain the ordinary safe-retry path.

The engine records recovery-check start/completion events without recording raw action inputs. `file.write` also uses exclusive-create (`O_EXCL`) on retry after an absence result, preventing a newly appearing target from being silently truncated between reconciliation and creation.

## 4. Failure windows and limits

Covered design cases:
- Crash before the side effect: reconciliation finds no effect; the step can proceed.
- Crash after a database insert but before step completion: the unique key finds the existing row and avoids a duplicate.
- Crash after a file write but before step completion: a matching hash is accepted without rewriting.
- Partial or conflicting file state: the retry stops for owner intervention.
- Changed action input on the same task step: the database-backed tools detect a fingerprint conflict.

This does **not** provide universal exactly-once semantics. It does not make arbitrary future tools idempotent. Every new side-effecting tool must declare its retry policy and provide a tool-specific reconciliation method or be marked manual-only. External systems that do not expose idempotency keys or authoritative read-back may require manual resolution.

The execution fingerprint is an application-level consistency control, not a signature against a database administrator or compromised application server.

## 5. Database schema application

The Drizzle schema declares the nullable columns and unique indexes. Test setup recreates its disposable database and applies the schema using `drizzle-kit push`.

Before any future deployment, the target database schema must be updated and verified before running code that depends on these columns. This branch has not been deployed and no production database was accessed.

## 6. Verification requirements

The automated tests simulate an interruption after the durable effect but before the engine records step completion. They verify that:
- A report is not inserted twice.
- A memory record is not inserted twice.
- A file with the intended content is not rewritten on retry.
- A file with conflicting content is not overwritten.
- Execution keys remain stable while fingerprints change when action input changes.

Passing these tests proves the covered synthetic paths only. It is not a production crash test or an independent security review.

## 7. Retry classification invariant

The retry policy is mandatory on the shared `ToolSpec` contract. All 13 registered tools declare a value. The three durable write tools use `reconcile_first`; read-only tools use `safe_retry`. A registry-level test checks that every tool is classified and that every `reconcile_first` tool provides a reconciliation implementation. The engine's retry branch fails closed for any value other than the two explicitly permitted retry paths.
