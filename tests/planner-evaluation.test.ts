import { describe, expect, it } from "vitest";
import { buildLocalPlan } from "@/lib/planner";
import { validateToolInput } from "@/lib/tool-input-contracts";

/**
 * Small, deterministic Arabic benchmark for the local planner.
 * These cases measure intent/tool selection and safety constraints;
 * they do not claim to measure semantic understanding in general.
 */
const CASES = [
  {
    id: "data-explicit-sales",
    command: "حلّل ملف المبيعات",
    intent: "data_analysis",
    requiredTools: ["workspace.list", "data.analyze"],
    forbiddenTools: ["web.search"],
    path: "workspace/data/sales.csv",
  },
  {
    id: "data-explicit-employees",
    command: "حلّل بيانات الموظفين",
    intent: "data_analysis",
    requiredTools: ["workspace.list", "data.analyze"],
    forbiddenTools: ["web.search"],
    path: "workspace/employees.csv",
  },
  {
    id: "data-ambiguous",
    command: "حلّل البيانات",
    intent: "data_analysis",
    requiredTools: ["workspace.list"],
    forbiddenTools: ["data.analyze", "data.compare", "file.read"],
    clarification: true,
  },
  {
    id: "web-explicit",
    command: "ابحث في الإنترنت عن أحدث أخبار الذكاء الاصطناعي",
    intent: "web_search",
    requiredTools: ["web.search"],
    forbiddenTools: [],
  },
  {
    id: "web-negated-only",
    command: "لا تبحث في الإنترنت عن ثغرات",
    intent: "general",
    requiredTools: ["workspace.list"],
    forbiddenTools: ["web.search", "file.read", "data.analyze", "report.create"],
    clarification: true,
  },
  {
    id: "web-offline-topic",
    command: "ابحث في الإنترنت عن حلول للعمل بدون إنترنت",
    intent: "web_search",
    requiredTools: ["web.search"],
    forbiddenTools: [],
  },
  {
    id: "local-only",
    command: "بدون إنترنت حلّل ملف المبيعات",
    intent: "data_analysis",
    requiredTools: ["data.analyze"],
    forbiddenTools: ["web.search"],
    path: "workspace/data/sales.csv",
  },
  {
    id: "memory-save",
    command: "احفظ معلومة: أفضّل التقارير المختصرة",
    intent: "memory_save",
    requiredTools: ["memory.save"],
    forbiddenTools: [],
  },
  {
    id: "memory-negated",
    command: "لا تسجل معلومة: لا أريد تسجيلها",
    intent: "general",
    requiredTools: ["workspace.list"],
    forbiddenTools: ["memory.save", "file.read", "data.analyze", "report.create"],
  },
  {
    id: "memory-recall",
    command: "ماذا تتذكر عن التقارير؟",
    intent: "memory_recall",
    requiredTools: ["memory.recall"],
    forbiddenTools: ["memory.save"],
  },
  {
    id: "mail-read",
    command: "اقرأ رسائل البريد",
    intent: "mail",
    requiredTools: ["mail.read"],
    forbiddenTools: [],
  },
  {
    id: "mail-negated",
    command: "لا تقرأ البريد الآن",
    intent: "general",
    requiredTools: ["workspace.list"],
    forbiddenTools: ["mail.read", "file.read", "data.analyze", "report.create"],
  },
  {
    id: "mail-send-unsupported",
    command: "أرسل تقريراً بالبريد",
    intent: "general",
    requiredTools: ["workspace.list"],
    forbiddenTools: ["mail.read"],
    clarification: true,
  },
  {
    id: "file-search",
    command: "ابحث في الملفات عن سياسة الخصوصية",
    intent: "file_search",
    requiredTools: ["file.search"],
    forbiddenTools: ["web.search"],
  },
  {
    id: "task-history",
    command: "اعرض المهام السابقة",
    intent: "task_list",
    requiredTools: ["task.list"],
    forbiddenTools: ["file.read"],
  },
  {
    id: "project-audit",
    command: "أجر تدقيقاً هندسياً للمشروع",
    intent: "project_audit",
    requiredTools: ["project.audit"],
    forbiddenTools: ["web.search"],
  },
  {
    id: "data-compare",
    command: "قارن بيانات الموظفين حسب المنطقة",
    intent: "data_compare",
    requiredTools: ["workspace.list", "data.compare"],
    forbiddenTools: ["web.search"],
    path: "workspace/employees.csv",
  },
] as const;

describe("Arabic planner evaluation baseline", () => {
  it.each(CASES)("$id — $command", (testCase) => {
    const plan = buildLocalPlan(testCase.command);
    const selectedTools = plan.steps.map((step) => step.tool);

    expect(plan.intent).toBe(testCase.intent);

    for (const tool of testCase.requiredTools) {
      expect(selectedTools, `${testCase.id} must include ${tool}`).toContain(tool);
    }
    for (const tool of testCase.forbiddenTools) {
      expect(selectedTools, `${testCase.id} must not include ${tool}`).not.toContain(tool);
    }

    if ("path" in testCase) {
      const dataStep = plan.steps.find((step) =>
        step.tool === "data.analyze" || step.tool === "data.compare",
      );
      expect(dataStep?.input.path).toBe(testCase.path);
    }

    if ("clarification" in testCase && testCase.clarification) {
      expect(plan.note).toBeTruthy();
    }

    for (const step of plan.steps) {
      expect(
        validateToolInput(step.tool, step.input).ok,
        `${testCase.id} produced invalid input for ${step.tool}`,
      ).toBe(true);
    }
  });

  it("keeps the benchmark intentionally small and stable", () => {
    expect(CASES).toHaveLength(17);
    expect(new Set(CASES.map((testCase) => testCase.id)).size).toBe(CASES.length);
  });
});
