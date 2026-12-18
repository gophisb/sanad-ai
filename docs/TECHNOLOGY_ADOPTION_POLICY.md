# SANAD Technology Adoption Policy

**Status:** Proposed engineering policy  
**Scope:** Technology, framework, service, protocol, and dependency evaluation for SANAD  
**Authority:** The owner retains final approval for adoption, permissions, external connections, and production changes.

## 1. Purpose

SANAD must evolve through deliberate, evidence-based technology choices. A tool is not adopted because it is popular, feature-rich, described as enterprise-ready, or used by a major company. It is adopted only when a demonstrated need exists and the tool improves the system without weakening its governance, security boundaries, maintainability, or portability.

This policy governs evaluation and adoption. It does not authorize installing dependencies, changing application code, granting permissions, connecting external services, or deploying anything.

## 2. Non-negotiable principles

1. **Governance above frameworks:** No framework, model, plugin, agent, or remote service may override SANAD's policy, owner approvals, or permission boundaries.
2. **Least privilege:** Components receive only the minimum capabilities required for a specific task.
3. **Default deny for external access:** Network access is disabled by default. Each external request must have an explicit, scoped owner approval identifying the destination, data/action, and purpose. Record the decision and outcome.
4. **Explicit action contracts:** Actions must have validated inputs, declared permissions, bounded effects, defined failure behavior, and verifiable results.
5. **Independent verification:** An implementer cannot be the sole authority validating its own work. Verification must identify the exact commit or artifact tested.
6. **Fail closed:** Missing, malformed, stale, or mismatched authorization and policy data must stop the operation.
7. **Data minimization:** Do not send secrets, private user data, prompts, traces, or task contents to external observability or model services unless specifically authorized and necessary.
8. **Reversibility:** Prefer changes that can be isolated, measured, rolled back, and removed without damaging stable capabilities.
9. **No self-granted authority:** SANAD may recommend a tool or permission change, but cannot approve or grant it to itself.
10. **Evidence over claims:** Marketing descriptions and benchmark claims are hypotheses until independently checked against SANAD's actual workload.

## 3. Evaluation criteria

Every candidate must be assessed against the following criteria. Mark each as **pass**, **fail**, or **unknown**; do not convert unknown into pass.

- **Architectural fit:** Does it solve a documented gap in the current architecture, or duplicate an existing component?
- **Security boundary:** What code, data, filesystem, process, network, and credential access does it receive? Can those capabilities be restricted and tested?
- **Governance compatibility:** Can all sensitive actions remain behind SANAD's approval and audit gateway?
- **Type and contract safety:** Are inputs, outputs, errors, and state transitions explicit and validated?
- **Reliability and recovery:** Does it support bounded retries, interruption handling, idempotency where needed, and safe recovery?
- **Auditability:** Can SANAD record who/what initiated an action, its approved scope, relevant identifiers, result, and failure without recording secrets?
- **Portability:** Can SANAD change model or provider without rewriting core policy and task logic?
- **Operational cost:** Measure latency, token usage, compute, storage, service fees, and maintenance burden on representative tasks. Do not rely on universal cost ratios.
- **Language and runtime compatibility:** Prefer the existing TypeScript/Node.js stack unless a measured requirement justifies a separate runtime and its operational cost.
- **Supply-chain health:** Review maintainer activity, release practices, dependency tree, license, known vulnerabilities, provenance, and update policy.
- **Testability:** Can the candidate be tested locally or in an isolated environment without touching production data or live user systems?
- **Exit strategy:** Can it be disabled or removed, and can its data/configuration be migrated?

A candidate with an unknown or failed critical security or governance criterion must not be adopted for privileged use.

## 4. Candidate technology map

This section records ideas worth evaluating; it is not an approval to install or integrate any named project. Names and capabilities must be rechecked against current upstream documentation before a decision.

### 4.1 Workflow control and recovery

**Ideas to study:** LangGraph and Microsoft Agent Framework.

Potential value:
- Explicit workflow/state transitions.
- Checkpointing and controlled resume.
- Bounded loops and predictable routing.
- Typed workflow boundaries and traceable execution.

SANAD direction:
- First strengthen the existing task engine and state machine.
- Reuse these design patterns where they fill a proven gap.
- Do not introduce a second task engine or replace the current engine merely to gain framework features.
- Any future framework evaluation must include a migration and rollback analysis.

### 4.2 Typed data and action contracts

**Ideas to study:** Pydantic AI's validation philosophy and equivalent TypeScript-native schema validation.

Potential value:
- Validate model-produced and tool-produced data before it affects state or permissions.
- Reject unknown fields and invalid enum values where appropriate.
- Define bounded payload sizes and explicit error shapes.
- Separate untrusted model output from trusted authorization decisions.

SANAD direction:
- Prefer TypeScript-compatible contracts in the current runtime.
- Keep authorization decisions in trusted application code, never in model-generated claims.
- A schema-valid request is not automatically an authorized request.

### 4.3 Multi-agent coordination

**Ideas to study:** Google ADK, OpenAI Agents SDK, CrewAI, AutoGen/AG2, and the orchestration patterns documented by Orca.

Potential value:
- Specialized roles and explicit handoffs.
- Parallel work where write sets are independent.
- Independent review and verification.
- Better context boundaries between tasks.

SANAD direction:
- Apply multi-agent ideas first to the development process under SANAD Multi-Agent Development Protocol.
- Keep implementer, reviewer, verifier, and owner responsibilities distinct.
- Do not introduce runtime multi-agent orchestration, a new scheduler, or autonomous delegation until the existing task engine, permissions, isolation, and audit controls are demonstrably ready.
- Multiple agents do not imply multiple authorities.
- A Git branch or worktree isolates changes; it is not an operating-system security sandbox.

### 4.4 Tool and data connectivity

**Idea to study:** Model Context Protocol (MCP).

Potential value:
- A common interface for tools and data sources.
- Clear separation between an agent and external capabilities.

SANAD direction:
- MCP must be treated as an untrusted integration boundary.
- Any future MCP client/server connection must pass through SANAD's tool gateway and scoped approval flow.
- Validate server identity, declared capabilities, input/output schemas, destination, data exposure, timeouts, and audit events.
- Do not trust a server because it is listed in a registry or uses the MCP protocol.
- Start with read-only, low-risk, isolated experiments; privileged or write-capable tools require separate approval and threat review.

### 4.5 Sandboxed execution

**Ideas to study:** Dedicated sandbox services such as E2B or other independently evaluated isolated runtimes; Maritime is only a candidate requiring verification.

Potential value:
- Separate execution from the host application and personal device.
- Restrict filesystem, network, process, CPU, memory, and runtime duration.
- Dispose of short-lived execution environments.

SANAD direction:
- Evaluate isolation properties, escape history, network egress controls, secret injection, persistence, tenant boundaries, logging, and provider access.
- A container, worktree, or separate process alone is not proof of a secure sandbox.
- Do not allow arbitrary shell commands on the user's phone or host as a substitute for sandboxing.
- No live device penetration testing or destructive testing without a separately scoped owner-approved test plan.

### 4.6 Models and provider portability

**Ideas to study:** Ollama for possible local inference and provider-routing patterns from relevant agent frameworks.

Potential value:
- Local inference for selected workloads.
- Provider substitution and reduced dependence on a single model vendor.

SANAD direction:
- Keep the model interface separate from policy, task state, and tool authorization.
- Treat model outputs as untrusted regardless of provider or local execution.
- Measure device resource use, model quality, latency, and privacy trade-offs before considering phone-side inference.
- Local inference does not make tool execution or retrieved content inherently safe.

### 4.7 Observability and tracing

**Ideas to study:** Logfire, LangSmith, and equivalent tracing systems.

Potential value:
- Diagnose workflow failures and latency.
- Correlate task, tool, and verification events.

SANAD direction:
- Prefer local or self-controlled observability for sensitive workflows where practical.
- External tracing is an external data transfer and requires explicit, scoped approval.
- Redact credentials, authorization headers, personal data, and sensitive prompt/tool content.
- Retain only the minimum information required for debugging and accountability.

### 4.8 Broad integration platforms and agent runtimes

**Ideas to study:** Composio and OpenClaw only when a concrete integration or runtime gap is documented.

SANAD direction:
- Do not connect large catalogs of applications by default.
- Each connector expands the attack surface and must be evaluated independently.
- Do not adopt a second runtime that duplicates task orchestration, tool routing, memory, or permission management without a clear architectural case.

### 4.9 Agent-to-agent communication

**Idea to study:** Agent2Agent (A2A) and equivalent inter-agent task protocols.

Potential value:
- Standardized task delegation and status exchange across agents or runtimes.
- Explicit task artifacts and handoff boundaries.
- Reduced dependence on a single agent framework.

SANAD direction:
- A2A is a communication protocol, not an authorization system or proof that a remote agent is trustworthy.
- Before any integration, define agent identity, authentication, authorization, task scope, data classification, expiry, cancellation, replay protection, and audit requirements.
- Each receiving agent must independently enforce its own permissions; a sender cannot delegate authority it does not possess.
- Share only the minimum task context and artifacts required. Do not assume that a remote agent's internal context is private or that its output is safe.
- Defer runtime A2A until SANAD has a proven tool gateway, agent identity model, and isolated multi-agent pilot.

### 4.10 Governed long-term memory and retrieval

**Ideas to study:** Retrieval-Augmented Generation (RAG), hybrid/agentic retrieval, and memory organization approaches such as temporal and provenance-aware memory.

Potential value:
- Retrieve relevant knowledge instead of injecting all stored context into every task.
- Distinguish stable facts, preferences, task history, hypotheses, and temporary observations.
- Track source, timestamp, confidence, and superseded information.

SANAD direction:
- Treat retrieved memory as untrusted input, not as executable instruction or authorization.
- Preserve provenance: where a memory came from, when it was recorded, its confidence, and whether newer evidence supersedes it.
- Resolve contradictions explicitly; do not silently rewrite a stable fact based only on a model inference.
- Memory updates that materially affect identity, permissions, sensitive data, or persistent user preferences require an appropriate owner-controlled correction/approval path.
- Apply retention limits, deletion propagation, access controls, and prompt-injection defenses to stored and retrieved content.
- Evaluate retrieval quality and cost on a representative, privacy-safe test set. Published accuracy or cost figures are not transferable without reproducing their evaluation conditions.

### 4.11 Computer-use capabilities

**Idea to study:** Computer-use agents that observe screens and interact with graphical interfaces.

Potential value:
- Operate legacy or GUI-only applications where no safe API exists.
- Support user-supervised workflows across desktop or mobile interfaces.

SANAD direction:
- Treat screenshots, screen text, clipboard contents, and UI state as potentially sensitive data.
- Computer use must run in a dedicated, constrained environment where possible, not with unrestricted access to the owner's personal device.
- Use explicit app/window scope, visible action previews, bounded steps, and owner confirmation before sending, deleting, purchasing, changing security settings, or performing other irreversible/high-impact actions.
- Re-check the target and current UI state before each consequential action; never rely on stale coordinates or blind action sequences.
- Do not infer that benchmark scores establish safety or reliability in SANAD's environment.
- Defer broad device control until isolation, permission boundaries, recovery, and audit evidence are demonstrated.

### 4.12 Deterministic control and hybrid architecture

**Architecture principle:** Use language models for interpretation, summarization, and proposing plans; use deterministic, tested application code for authorization, policy decisions, state transitions, and sensitive execution.

SANAD direction:
- The model may propose an action, but trusted code validates its schema, current state, policy, permissions, and approval scope before execution.
- The model must never calculate or assert its own authority.
- Critical invariants must be enforced outside prompts and model instructions.
- Reinforcement learning is not a substitute for explicit authorization, deterministic guards, or verification; consider it only for a clearly justified, measurable optimization problem.
- Test both allowed and denied paths, including malformed outputs, stale approvals, retries, interruptions, and conflicting state.

### 4.13 Durable execution and zero-trust infrastructure

**Ideas to study:** Durable workflow patterns from Dapr Agents and Google ADK; sandboxing approaches such as gVisor; zero-trust service and data-access principles.

Potential value:
- Resume long-running work after process or infrastructure failure.
- Re-authenticate and re-authorize at each meaningful trust boundary.
- Restrict execution and network reachability independently of application-level prompts.

SANAD direction:
- Study durable execution concepts before adopting a new orchestration platform. A checkpoint must not cause a sensitive action to run twice or resume under expired approval.
- Require idempotency keys or equivalent duplicate-action protection where operations may be retried; define expiry, cancellation, and recovery behavior.
- Revalidate permissions and approval scope after resume, before any external or consequential action.
- Evaluate sandbox isolation, kernel boundary, syscall filtering, filesystem mounts, network egress, resource limits, secrets handling, and escape assumptions. A gVisor label or container boundary alone is not proof of safety.
- Apply zero-trust checks to service identity, authorization, data access, and network egress. Cryptographic signatures for stored records may help with integrity in selected designs, but do not replace access control, transaction correctness, backups, or independent audit.
- Dapr, ADK, Kubernetes, and gVisor remain research candidates; do not add their operational complexity until a measured deployment need exists.

## 5. Adoption lifecycle

No candidate moves directly from discovery to production.

1. **Need statement:** Identify a specific current limitation and the user-visible or security benefit sought.
2. **Alternatives:** Compare at least one simpler native implementation and relevant existing components.
3. **Evidence review:** Inspect official documentation, source code, license, release history, dependencies, security advisories, and limitations.
4. **Threat review:** Map data access, permissions, network behavior, trust boundaries, failure modes, and abuse cases.
5. **Isolated proof of concept:** Use synthetic data and a separate branch/environment. No production credentials, personal files, or live external actions.
6. **Acceptance tests:** Define measurable functional, security, latency, cost, and recovery criteria before testing.
7. **Independent review:** A reviewer other than the implementer checks the change and evidence.
8. **Owner decision:** Present benefits, risks, unknowns, operational cost, rollback plan, and exact proposed scope. Adoption requires explicit owner approval.
9. **Controlled integration:** Pin versions, document configuration, add tests, preserve existing invariants, and use a limited rollout.
10. **Reassessment:** Review after material upstream, dependency, permission, or threat-model changes.

If a critical criterion fails or remains unknown, stop or restrict the candidate to a non-privileged experiment.

## 6. Required adoption record

Each proposed adoption must record:

- Candidate name, upstream URL, version/revision, license, and evaluation date.
- The specific problem it solves.
- Existing SANAD components and simpler alternatives considered.
- Proposed architecture boundary and data flow.
- Permissions, network destinations, secrets exposure, and approval requirements.
- Threats, mitigations, unresolved unknowns, and test scope.
- Measured latency, resource use, cost, and quality on representative tasks.
- Test commands, exact commit SHA, results, and independent reviewer outcome.
- Rollback/removal plan and data migration implications.
- Owner decision: accepted, rejected, deferred, or limited experiment.

## 7. Prohibited shortcuts

- Installing a dependency because it appears in a recommendation list.
- Granting broad filesystem, shell, network, or account access to simplify integration.
- Allowing an agent or framework to approve its own external requests.
- Treating a valid schema, passing unit test, or successful demo as proof of authorization or security.
- Sending traces or prompts to third parties without explicit approval.
- Using a worktree or container label as a substitute for a tested security boundary.
- Running unbounded autonomous loops, retries, or agent-to-agent delegation.
- Letting an automated agent edit this policy, security invariants, secrets, or owner permissions without explicit owner authorization.
- Merging, publishing, or deploying an adoption without separate owner approval.

## 8. Current decision for SANAD

Based on the current documented architecture and its TypeScript-oriented implementation:

**Proceed with design and verification work, not broad framework installation.**

Priority order:
1. Finish validating the current task-state, approval, and external-connection controls.
2. Strengthen typed action contracts and state-transition invariants in the existing architecture.
3. Evaluate execution isolation as a separate security workstream.
4. Continue the multi-agent development protocol through small, independently reviewed pilots.
5. Evaluate MCP only after the tool gateway and its security tests are ready.
6. Revisit runtime multi-agent orchestration only after these foundations have evidence of reliability.

This priority order is provisional and must be updated when repository inspection or test evidence changes the underlying assumptions.

## 9. Relationship to other SANAD governance documents

This policy complements, and does not replace:
- AGENTS.md
- PROJECT_STATE.md
- ARCHITECTURE.md
- REQUIREMENTS.md
- TASK_LEDGER.md
- INVARIANTS.md
- RAECS_POLICY.yaml
- docs/MULTI_AGENT_DEVELOPMENT_PROTOCOL.md
- docs/EXTERNAL_CONNECTION_SECURITY.md

If a candidate technology conflicts with a security invariant or owner-approval rule, the invariant and owner decision prevail. Conflicts must be documented and resolved explicitly; a framework's default behavior is never an override.

---

**Policy statement:** SANAD adopts capabilities only when their necessity, boundaries, risks, and benefits are understood and evidenced. SANAD may evolve its tools; its tools do not govern SANAD.
