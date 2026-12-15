/**
 * Owner authentication was removed at the owner's explicit request (v1.2.1).
 * This project now runs in OPEN LOCAL MODE: every API route is reachable
 * without a session code.
 *
 * The internal SECURITY GATE is unchanged and remains mandatory: tool calls
 * still pass through `evaluateGate` against the owner policy, sensitive steps
 * still require explicit approval, file access stays scoped, and every decision
 * is written to the append-only audit trail.
 *
 * This shim keeps all existing route handlers compiling: `requireOwnerApi`
 * resolves to `null`, which the routes treat as "request allowed".
 */
export async function requireOwnerApi(_request: Request): Promise<Response | null> {
  return null;
}
