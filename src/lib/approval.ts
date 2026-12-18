export type OwnerApprovalDecision = "granted" | "denied";

/**
 * Accept only an explicit owner decision. Missing or unknown values must never
 * be interpreted as approval.
 */
export function parseOwnerApprovalDecision(value: unknown): OwnerApprovalDecision | null {
  if (value === "granted" || value === "denied") return value;
  return null;
}
