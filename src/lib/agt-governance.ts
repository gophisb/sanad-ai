import { PolicyEngine } from "@microsoft/agent-governance-sdk";

/**
 * AGT is an additional tool-identity allowlist, not a replacement for SANAD's
 * owner-controlled policy gate. The native gate still decides enabled scopes
 * and owner approvals after this check.
 */
export const AGT_TOOL_ACTIONS = [
  "sanad.tool.workspace.list",
  "sanad.tool.file.read",
  "sanad.tool.file.write",
  "sanad.tool.project.audit",
  "sanad.tool.data.analyze",
  "sanad.tool.mail.read",
  "sanad.tool.report.create",
  "sanad.tool.memory.save",
  "sanad.tool.memory.recall",
  "sanad.tool.web.search",
  "sanad.tool.file.search",
  "sanad.tool.data.compare",
  "sanad.tool.task.list",
] as const;

const agtPolicy = new PolicyEngine(
  AGT_TOOL_ACTIONS.map((action) => ({ action, effect: "allow" as const })),
);

export type AgtPolicyDecision = ReturnType<PolicyEngine["evaluate"]>;

export function evaluateAgtToolAction(toolName: string): {
  allowed: boolean;
  decision: AgtPolicyDecision;
  action: string;
} {
  const action = `sanad.tool.${toolName}`;
  const decision = agtPolicy.evaluate(action, {
    agent: "sanad-command-agent",
    surface: "task-engine",
  });
  return { allowed: decision === "allow", decision, action };
}
