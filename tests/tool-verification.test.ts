import { describe, expect, it } from "vitest";
import { TOOLS } from "@/lib/tools";

describe("post-action verification registry", () => {
  it("requires a read-back verifier for every durable write tool", () => {
    const durableWrites = ["file.write", "memory.save", "report.create"];
    for (const name of durableWrites) {
      expect(TOOLS[name], name).toBeDefined();
      expect(TOOLS[name].requiresVerification, name).toBe(true);
      expect(typeof TOOLS[name].verify, name).toBe("function");
    }
  });

  it("does not mark read-only or external tools as durable local writes", () => {
    for (const name of ["file.read", "workspace.list", "memory.recall", "web.search"]) {
      expect(TOOLS[name].requiresVerification, name).not.toBe(true);
    }
  });

  it("has no registered tool that requests verification without implementing it", () => {
    for (const tool of Object.values(TOOLS)) {
      if (tool.requiresVerification) expect(typeof tool.verify, tool.name).toBe("function");
    }
  });
});
