import { evaluateAgtToolAction } from "@/lib/agt-governance";
import type {
  PolicySectionName,
  RiskLevel,
  SecurityPolicy,
  ToolInput,
} from "@/lib/types";

export type GateDecision = {
  decision: "allow" | "require_approval" | "deny";
  rule: string;
  reason: string;
  risk: RiskLevel;
  /** The section that decided the outcome (or the primary one). */
  section: PolicySectionName;
  /** All sections evaluated with full semantics (enabled + approval). */
  sections: PolicySectionName[];
};

/** Anything the gate can evaluate — every ToolSpec satisfies this shape. */
export type GateSubject = {
  name: string;
  section: PolicySectionName;
  risk: RiskLevel;
  alsoRequires?: PolicySectionName[];
  requiresEnabled?: PolicySectionName[];
};

const SECTION_LABELS: Record<PolicySectionName, string> = {
  none: "بدون تصريح",
  local_read: "قراءة محلية",
  file_write: "كتابة ملفات",
  project_inspect: "فحص بنية المشروع",
  data_analysis: "تحليل بيانات",
  report_write: "إنشاء تقارير",
  memory_write: "كتابة الذاكرة",
  internet: "الإنترنت",
  command_exec: "تنفيذ أوامر",
};

export function sectionLabel(section: PolicySectionName): string {
  return SECTION_LABELS[section] ?? section;
}

export function gateSections(subject: GateSubject): {
  full: PolicySectionName[];
  enabledOnly: PolicySectionName[];
} {
  const full = Array.from(new Set([subject.section, ...(subject.alsoRequires ?? [])])).filter(
    (name) => name !== "none",
  );
  const enabledOnly = Array.from(new Set(subject.requiresEnabled ?? [])).filter(
    (name) => name !== "none" && !full.includes(name),
  );
  return { full, enabledOnly };
}

function readSection(
  policy: SecurityPolicy,
  name: PolicySectionName,
): { enabled?: unknown; approval_required?: unknown } | undefined {
  const value = (policy as unknown as Record<string, unknown>)[name];
  return typeof value === "object" && value !== null
    ? (value as { enabled?: unknown; approval_required?: unknown })
    : undefined;
}

/**
 * THE SECURITY GATE — the single decision point for every tool call.
 * It is intentionally independent from the planner/model: a plan can request
 * anything; the gate decides. Rules (strictest wins, fail-safe by default):
 *  1. any required section that is not explicitly enabled → deny
 *  2. any full-semantics section whose approval flag is not explicitly false → require_approval
 *  3. otherwise → allow
 */
export function evaluateGate(
  subject: GateSubject,
  input: ToolInput,
  policy: SecurityPolicy,
): GateDecision {
  void input;
  const { full, enabledOnly } = gateSections(subject);
  const base = { risk: subject.risk, sections: full };

  // AGT's independent tool allowlist runs before SANAD's dynamic owner policy.
  // A missing AGT registration fails closed; AGT can never grant a native approval.
  const agtDecision = evaluateAgtToolAction(subject.name);
  if (!agtDecision.allowed) {
    return {
      ...base,
      decision: "deny",
      section: full[0] ?? "none",
      rule: "agt_tool_not_registered",
      reason: `AGT رفض الأداة غير المسجلة: ${subject.name}`,
    };
  }

  for (const name of [...full, ...enabledOnly]) {
    if (readSection(policy, name)?.enabled !== true) {
      return {
        ...base,
        decision: "deny",
        section: name,
        rule: `${name}_disabled`,
        reason: `القسم «${sectionLabel(name)}» معطّل في السياسة الأمنية (${subject.name})`,
      };
    }
  }

  if (full.length === 0) {
    return {
      ...base,
      decision: "allow",
      section: "none",
      rule: "readonly_unrestricted",
      reason:
        enabledOnly.length > 0
          ? `أداة بيانات وصفية؛ تتطلب فقط تفعيل: ${enabledOnly.map(sectionLabel).join("، ")}`
          : "أداة قراءة غير حساسة لا تتطلب تصريحاً",
    };
  }

  const needApproval = full.filter(
    (name) => readSection(policy, name)?.approval_required !== false,
  );
  if (needApproval.length > 0) {
    return {
      ...base,
      decision: "require_approval",
      section: needApproval[0],
      rule: `${needApproval.join("+")}_approval_required`,
      reason: `السياسة تفرض موافقة صريحة من المالك قبل: ${needApproval.map(sectionLabel).join(" + ")}`,
    };
  }

  return {
    ...base,
    decision: "allow",
    section: full[0],
    rule: `${full.join("+")}_allowed`,
    reason: `مسموح وفق السياسة الحالية: ${full.map(sectionLabel).join(" + ")}`,
  };
}
