export type SearchApprovalDestination = {
  provider: string;
  host: string;
};

export type SearchApprovalScope = SearchApprovalDestination & {
  requestDigest: string;
  approvedAt: string;
};

export function createSearchApprovalScope(
  destination: SearchApprovalDestination,
  requestDigest: string,
  approvedAt: Date,
): SearchApprovalScope | null {
  if (!destination.provider || !destination.host || !requestDigest || Number.isNaN(approvedAt.getTime())) {
    return null;
  }
  return {
    provider: destination.provider,
    host: destination.host,
    requestDigest,
    approvedAt: approvedAt.toISOString(),
  };
}

export function matchesSearchApprovalScope(
  approved: unknown,
  destination: SearchApprovalDestination | null,
  requestDigest: string | null,
  approvedAt: Date | null,
): boolean {
  if (!approved || typeof approved !== "object" || Array.isArray(approved) ||
      !destination || !requestDigest || !approvedAt || Number.isNaN(approvedAt.getTime())) {
    return false;
  }
  const snapshot = approved as Partial<SearchApprovalScope>;
  return snapshot.provider === destination.provider &&
    snapshot.host === destination.host &&
    snapshot.requestDigest === requestDigest &&
    snapshot.approvedAt === approvedAt.toISOString();
}
