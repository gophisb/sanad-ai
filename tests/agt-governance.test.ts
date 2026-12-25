import { describe, expect, it } from "vitest";
import { AGT_TOOL_ACTIONS, evaluateAgtToolAction } from "@/lib/agt-governance";
import { evaluateGate } from "@/lib/gate";
import { defaultPolicy } from "@/lib/policy";
import { toolCatalog } from "@/lib/tools";

describe("Microsoft AGT governance adapter", () => {
  it("allows every tool registered by SANAD only when it has an AGT action", () => {
    const actions = new Set<string>(AGT_TOOL_ACTIONS);
    for (const tool of toolCatalog()) {
      expect(actions.has(`sanad.tool.${tool.name}`), tool.name).toBe(true);
      expect(evaluateAgtToolAction(tool.name).allowed, tool.name).toBe(true);
    }
  });

  it("fails closed for unknown or unregistered tools", () => {
    expect(evaluateAgtToolAction("system.shell").allowed).toBe(false);
    expect(evaluateAgtToolAction("unknown.tool").decision).toBe("deny");
  });

  it("does not let AGT allowlist override SANAD's owner policy", () => {
    const policy = defaultPolicy();
    policy.internet.enabled = false;
    const webSearch = toolCatalog().find((tool) => tool.name === "web.search");
    expect(webSearch).toBeDefined();
    const result = evaluateGate(webSearch!, {}, policy);
    expect(result.decision).toBe("deny");
    expect(result.rule).toBe("internet_disabled");
  });
});
