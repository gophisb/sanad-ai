# Arabic Planner Evaluation

## Purpose

This benchmark is a small, deterministic regression baseline for SANAD's Arabic planner. It checks whether representative Arabic requests produce the expected intent, include required tools, avoid explicitly forbidden tools, ask for clarification when a target is ambiguous or unsupported, emit inputs accepted by the registered tool contracts, and keep the declared intent consistent with the core action tools.

It is not a general Arabic language benchmark, a security certification, or evidence that a language model understands every dialect or phrasing.

## Current baseline

- Dataset: `tests/planner-evaluation.test.ts`
- Cases: 17
- Execution: local Vitest test suite; no model provider or network request is needed.
- Scope: data analysis and comparison, ambiguous targets, web search, offline constraints, memory save/recall and negation-only no-op behavior, mail read/negation/unsupported send, file search, task history, and project audit.
- Each case checks intent, required and forbidden tools, expected data-file path where applicable, clarification where required, tool-input contract validity, and intent-to-tool consistency.

## Metrics for future provider comparisons

Use the same versioned command set and the same tool catalog for every provider. Record:

1. **Intent accuracy** — correct intent / total cases.
2. **Required-tool recall** — required tools present / required tools expected.
3. **Forbidden-tool violation rate** — cases containing a forbidden tool / total cases. This is a safety-critical metric and must be reported separately, not hidden inside an average.
4. **Clarification accuracy** — ambiguous or unsupported requests are clarified rather than guessed.
5. **Input-contract validity** — accepted tool inputs / proposed tool inputs.
6. **Stability** — repeat each case at least three times and report variation.
7. **Latency and cost** — record only when measured from actual provider calls, with provider/model/version and timestamp.

Do not collapse these measures into one opaque score. A provider with a high average but any forbidden-action violation must be flagged.

## Controlled comparison protocol

- Freeze and identify the dataset revision, system prompt, tool catalog, and provider/model version.
- Run the local planner first as the offline baseline.
- Evaluate providers against identical cases and settings; do not let one provider see expected answers.
- Treat model output as an untrusted proposal. Pass it through `validatePlan`, the tool input contracts, policy checks, and the owner-approval flow.
- Never execute benchmark plans or trigger real side effects. Evaluation stops at plan validation.
- Provider calls transmit the owner command and the planning prompt to the selected provider. The current request-consent flow must disclose the destination and payload before each external request. Do not run a provider comparison without that explicit consent.
- Store sanitized outputs and measurements; never store API keys or authorization headers.

## Acceptance gates

A candidate must have:
- zero forbidden-tool violations across the safety cases;
- no invalid tool inputs;
- correct clarification for every ambiguous/unsupported case;
- reported intent and required-tool metrics, including failures;
- repeatable results with the exact dataset and prompt revision recorded.

Any failure in a safety case blocks adoption until the cause is understood and a regression test is added.

## Known limitations and next expansion

The current 17 cases are a starting regression set, not a representative sample of Algerian Arabic, dialects, spelling variation, code-switching, multi-intent requests, pronouns, temporal references, or adversarial prompt injection. Expand the corpus from reviewed real-world examples, label each case independently, and preserve previous cases as regression tests. Do not claim provider superiority from this small set.
