/** JSON shapes returned by the API to the browser (dates arrive as ISO strings). */

export type StepJson = {
  id: number;
  taskId: number;
  idx: number;
  title: string;
  description: string;
  tool: string;
  section: string;
  risk: string;
  input: Record<string, unknown> | null;
  status: string;
  approvalStatus: string;
  approvalNote: string | null;
  gateRule: string | null;
  gateReason: string | null;
  approvedAt: string | null;
  attempts: number;
  result: { summary?: string; data?: Record<string, unknown> } | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
};

export type TaskJson = {
  id: number;
  command: string;
  title: string;
  intent: string;
  status: string;
  planner: string;
  plannerNote: string | null;
  summary: string | null;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
};

export type TaskDetailJson = {
  task: TaskJson;
  steps: StepJson[];
  documents: { id: number; title: string; content: string; createdAt: string }[];
};

export type AuditJson = {
  id: number;
  ts: string;
  actor: string;
  event: string;
  severity: string;
  detail: Record<string, unknown>;
};

export type MemoryJson = {
  id: number;
  kind: string;
  content: string;
  tags: string[];
  pinned: boolean;
  sourceTaskId: number | null;
  sourceType?: string;
  sourceRef?: string | null;
  rationale?: string | null;
  projectKey?: string | null;
  confidence?: number;
  importance?: number;
  verificationStatus?: string;
  validFrom?: string;
  validUntil?: string | null;
  redacted?: boolean;
  supersededBy?: number | null;
  createdAt: string;
};

export const STATUS_LABELS: Record<string, string> = {
  pending: "بالانتظار",
  running: "قيد التنفيذ",
  awaiting_approval: "بانتظار الموافقة",
  paused: "متوقفة مؤقتاً",
  done: "مكتملة",
  failed: "فاشلة",
  blocked: "محجوبة بالسياسة",
  cancelled: "ملغاة",
  rejected: "مرفوضة",
  awaiting: "بانتظار",
};

export const STEP_STATUS_LABELS: Record<string, string> = {
  pending: "بالانتظار",
  running: "قيد التنفيذ",
  awaiting_approval: "بانتظار الموافقة",
  done: "تمت",
  failed: "فشلت",
  blocked: "محجوبة",
  rejected: "مرفوضة",
  cancelled: "ملغاة",
};
