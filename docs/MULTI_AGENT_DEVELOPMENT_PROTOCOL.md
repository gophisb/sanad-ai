# SANAD Multi-Agent Development Protocol

**Document ID:** SANAD-MADP-001  
**Version:** 1.0  
**Status:** Proposed engineering protocol  
**Date:** 2026-12-18  
**Applies to:** Development and maintenance of SANAD  
**Inspiration:** Architectural patterns observed in Orca (agent orchestration, isolated workspaces, independent diff review, and verification loops). This document specifies SANAD's own process; it does not adopt Orca as a dependency.

---

## 1. Purpose and decision

This protocol defines how multiple AI agents may contribute to SANAD without creating shared authority, uncontrolled parallelism, or unreviewed changes.

The governing rule is:

> Multiple workers may contribute; authority remains singular, review remains independent, and no change is accepted without evidence and owner authorization where required.

This is a development protocol first. It does **not** authorize adding a multi-agent runtime to SANAD.

## 2. Scope boundaries

### In scope

- Assigning bounded development tasks to specialized agents.
- Isolating each worker's changes.
- Separating implementation from review and verification.
- Recording task scope, decisions, evidence, and outcomes.
- Returning failed checks to the responsible worker for a bounded repair.
- Preserving the owner's control over sensitive actions and acceptance.

### Explicitly out of scope

- Replacing SANAD's current task engine or state machine.
- Introducing runtime parallel agent execution in this phase.
- Giving agents independent authority to approve, merge, publish, or change policy.
- Treating Git worktrees as security sandboxes.
- Adding Orca, its code, or its dependencies to SANAD.
- Automatically granting network, shell, phone, credential, or repository permissions.

## 3. Roles and separation of duties

| Role | Responsibility | Must not |
|---|---|---|
| Owner | Defines intent, approves scope, decides sensitive actions and acceptance | Delegate final authority implicitly |
| Coordinator | Breaks approved work into bounded tasks and tracks dependencies | Expand scope or grant permissions |
| Implementer | Makes the assigned change in its isolated workspace | Approve its own change |
| Reviewer | Independently evaluates the diff against requirements, invariants, and threat model | Modify the implementation while acting as reviewer |
| Verifier | Runs the prescribed tests and records actual results | Report unrun checks as passed |
| Recorder | Maintains task evidence and decision records; may be a constrained system component | Rewrite or discard adverse evidence |

A single model may perform different roles sequentially only when the separation is explicit and the review is not represented as independent. For security-sensitive changes, use a distinct reviewer context or agent where practical.

## 4. Task contract

Every delegated task must have a written contract before work begins:

1. Unique task ID and parent task ID, if any.
2. Objective and reason.
3. Explicit in-scope and out-of-scope paths or components.
4. Expected behavior and acceptance criteria.
5. Relevant invariants and security constraints.
6. Allowed tools and permissions.
7. Network access status and the exact approval required, if any.
8. Dependencies and tasks that must not run concurrently.
9. Required tests and evidence.
10. Stop conditions and escalation route.

If scope, ownership, or a required permission is unclear, the worker must stop and ask. The coordinator cannot resolve ambiguity by silently broadening the task.

## 5. Workspace isolation

### Required development practice

- Each implementation task receives a separate Git branch and working directory; Git worktrees may be used to manage these directories.
- Workers must not share a mutable working tree.
- A worker may write only within its assigned workspace and authorized paths.
- Parallel tasks that touch overlapping files or coupled interfaces must be serialized or coordinated through an explicit interface contract.
- The base commit must be recorded before work starts.
- The final diff must be checked against that base commit.
- Workspaces are retained until review and verification are complete; cleanup is an explicit maintenance action.

### Security limitation

A Git branch or worktree is version-control isolation, **not** an operating-system security boundary. It does not by itself restrict filesystem access, processes, network access, credentials, or host resources.

Where a task is untrusted or high impact, use a separately constrained execution environment with least privilege. Do not place production secrets in a worker workspace. Never infer that a worker is contained merely because it has a separate worktree.

## 6. Independent review gate

The reviewer receives the task contract, relevant architecture/invariants, base commit, and proposed diff. The review must answer:

- Does the diff satisfy the task contract?
- Does it alter behavior outside the authorized scope?
- Does it weaken authentication, authorization, approval, audit, or data boundaries?
- Does it introduce new dependencies, network destinations, permissions, or persistence?
- Are error paths, rollback behavior, and failure states handled?
- Are tests meaningful and aligned with the changed behavior?
- Is documentation consistent with the implementation?

Review outcomes:

- **ACCEPT FOR VERIFICATION:** no blocking findings; proceed to tests.
- **CHANGES REQUIRED:** list precise findings and affected paths; return to implementer.
- **REJECT / ESCALATE:** scope breach, policy conflict, unexplained privilege increase, or unresolved high-impact risk.

The implementer must not edit the review record or mark its own work accepted. A review is not proof that tests passed.

## 7. Verification gate

The verifier runs the checks required by the task contract and records:

- Exact commit SHA tested.
- Exact commands or workflow names.
- Pass/fail result for each check.
- Relevant test counts and failure summaries.
- Environment limitations and checks not run.
- Any warnings or known non-blocking findings.

A check may be labelled **passed** only if it actually ran and returned success. A skipped, unavailable, or inconclusive check must be labelled accordingly.

A change cannot pass verification if the tested SHA differs from the reviewed SHA. Any code change after review invalidates the prior review and requires re-review of the new diff.

## 8. Bounded repair loop

When verification fails:

1. Preserve the original failure output.
2. Create a bounded repair task linked to the original task.
3. Assign the repair to the responsible implementer.
4. Do not expand scope to unrelated cleanup.
5. Re-run the failed checks and any regression checks required by the reviewer.
6. Re-review the resulting diff.
7. Stop after the configured retry limit or when failures indicate a design-level issue; escalate to the owner.

Retries must never erase or overwrite prior evidence.

## 9. Authority and approval rules

The following remain owner-controlled unless a separate explicit policy grants a narrowly scoped capability:

- Merging into protected or stable branches.
- Publishing or deploying.
- Changing authentication, authorization, approval, or security policy.
- Accessing or transmitting secrets.
- Enabling external network connections.
- Installing dependencies or changing supply-chain configuration.
- Destructive operations, data deletion, or irreversible migrations.
- Expanding an agent's tools, permissions, or execution environment.

Approval must be specific to the action, target, and scope. Approval for one task is not reusable for another task or a changed destination. Silence, task completion, or a green test suite is not approval.

## 10. Concurrency policy

Parallel work is allowed only when tasks have:

- Distinct write sets, or
- A reviewed interface contract that prevents conflicting edits, and
- No unresolved dependency on another task's unmerged output.

The coordinator must serialize tasks with overlapping write sets, shared schema migrations, shared security boundaries, or coupled state-machine changes.

Parallelism is an optimization, not a correctness requirement. When uncertain, work sequentially.

## 11. Evidence ledger

Each task must retain an append-only record containing:

- Task contract and assigned role identities.
- Base and final commit SHAs.
- Workspace/branch identity.
- Scope changes and approvals.
- Review findings and disposition.
- Verification commands, workflow links, and results.
- Repair attempts and prior failures.
- Final status and owner decision.

The ledger must distinguish observed facts from agent claims. It must not store secrets, access tokens, private keys, or unnecessary personal data.

## 12. Failure and stop conditions

Stop work and escalate when:

- The requested change conflicts with a documented invariant or owner instruction.
- The worker encounters data or permissions outside its task scope.
- A required external approval is missing, stale, or mismatched.
- The base branch changes in a way that invalidates the task assumptions.
- A test result is ambiguous or the reviewed SHA no longer matches.
- A change introduces an unexplained dependency, privilege, network destination, or destructive effect.
- A worker cannot establish the correctness of its proposed change.

Fail closed: inability to prove permission or correctness is not permission to proceed.

## 13. Adoption stages

### Stage 0 — Protocol only

Document roles, task contracts, review criteria, evidence, and owner gates. No runtime or repository automation is implied.

### Stage 1 — Controlled manual workflow

Use separate branches/worktrees and independent review for a small number of low-risk development tasks. Measure conflicts, review quality, and recovery cost.

### Stage 2 — Lightweight tooling

Only after Stage 1 is demonstrated, consider small tools for task manifests, workspace tracking, and evidence collection. Reuse existing GitHub and CI capabilities where sufficient.

### Stage 3 — Internal orchestration design

Only after requirements and threat analysis, consider whether SANAD needs internal worker registration, parent/child task relationships, scheduling, and concurrency controls. This requires a separate architecture decision and threat model; it is not authorized by this protocol.

## 14. Acceptance criteria for adopting this protocol

The protocol is ready for operational trial when a pilot demonstrates:

- Two non-overlapping tasks can be isolated without shared mutable workspaces.
- A reviewer can inspect a diff without changing it.
- Verification is tied to the exact reviewed commit.
- A failed check can be repaired without losing the original evidence.
- No worker can merge, publish, change policy, or access secrets outside explicit authorization.
- Conflicts and stop conditions are visible and handled predictably.
- The owner can inspect the complete task record and decide whether to accept the result.

## 15. Relationship to current SANAD architecture

This protocol is a development-process specification, not a claim that the listed capabilities already exist in SANAD.

The current task engine, state machine, approval controls, and audit mechanisms remain the existing implementation baseline. Do not add a second task engine, parallel scheduler, worker registry, or runtime orchestration layer as part of adopting this document.

Any future integration must first map its responsibilities onto the existing components, identify gaps, and produce a separate implementation plan with tests and rollback strategy.

---

## Final engineering rule

**Workers may execute within bounded scopes. Review must be independent. Verification must be evidence-based. Sensitive authority remains with the owner. SANAD's governance must not depend on any single agent, model, IDE, or orchestration product.**
