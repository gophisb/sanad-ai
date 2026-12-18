import { describe, expect, it } from "vitest";
import { parseOwnerApprovalDecision } from "@/lib/approval";

describe("owner approval decision parsing", () => {
  it("accepts only the two explicit owner decisions", () => {
    expect(parseOwnerApprovalDecision("granted")).toBe("granted");
    expect(parseOwnerApprovalDecision("denied")).toBe("denied");
  });

  it.each([
    undefined,
    null,
    "",
    "approve",
    "allow",
    "GRANTED",
    true,
    false,
    1,
    {},
  ])("rejects an absent or unknown decision: %j", (value) => {
    expect(parseOwnerApprovalDecision(value)).toBeNull();
  });
});
