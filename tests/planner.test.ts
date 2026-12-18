import { describe, expect, it } from "vitest";
import { validatePlan } from "@/lib/llm";
import { buildLocalPlan, extractMailFilter } from "@/lib/planner";

describe("local Arabic planner — offline (G2/G3)", () => {
  it.each([
    ["اقرأ رسائل البريد ولخّصها في تقرير", "mail", ["mail.read", "report.create", "file.write"]],
    [
      "حلّل ملف المبيعات وأنشئ تقريراً",
      "data_analysis",
      ["workspace.list", "data.analyze", "report.create", "file.write"],
    ],
    ["أجرِ تدقيقاً هندسياً للمشروع", "project_audit", ["project.audit", "report.create", "file.write"]],
    ["احفظ معلومة: أفضّل التقارير المختصرة", "memory_save", ["memory.save"]],
    ["ماذا تتذكر عن التقارير؟", "memory_recall", ["memory.recall"]],
    [
      "ابحث في الإنترنت عن أحدث إصدارات Next.js",
      "web_search",
      ["web.search", "report.create", "file.write"],
    ],
    ["اعرض ملاحظات المشروع", "general", ["workspace.list", "file.read", "report.create"]],
  ])("%s → %s", (command, intent, expectedTools) => {
    const plan = buildLocalPlan(command);
    expect(plan.intent).toBe(intent);
    expect(plan.steps.map((step) => step.tool)).toEqual(expectedTools);
  });

  it("extracts the right inputs", () => {
    expect(buildLocalPlan("حلّل ملف المبيعات وأنشئ تقريراً").steps[1].input.path).toBe(
      "workspace/data/sales.csv",
    );
    expect(buildLocalPlan("حلل بيانات الموظفين").steps[1].input.path).toBe("workspace/employees.csv");
    expect(buildLocalPlan("احفظ معلومة: أفضّل التقارير المختصرة").steps[0].input.content).toBe(
      "أفضّل التقارير المختصرة",
    );
    expect(buildLocalPlan("ماذا تتذكر عن التقارير؟").steps[0].input.query).toBe("التقارير");
    expect(buildLocalPlan("ابحث في الإنترنت عن أحدث إصدارات Next.js").steps[0].input.query).toBe(
      "أحدث إصدارات Next.js",
    );
  });

  it("mail filter only applies explicit markers (R-14)", () => {
    expect(extractMailFilter("اقرأ رسائل البريد ولخّصها في تقرير")).toBe("");
    expect(extractMailFilter("لخّص الرسائل العاجلة")).toBe("عاجل");
    expect(extractMailFilter("اعرض الرسائل من sara")).toBe("sara");
    expect(extractMailFilter("لخّص رسائل البريد من فضلك")).toBe("");
  });
});

describe("model plan validation — the model plans, it never authorises", () => {
  it("rejects unknown tools and oversized plans instead of silently changing the request", () => {
    expect(validatePlan({
      title: "خطة",
      intent: "web_search",
      steps: [
        { tool: "shell.exec", input: { cmd: "rm -rf /" } },
        { tool: "web.search", input: { query: "x" } },
      ],
    }, "test", "fallback")).toBeNull();

    expect(validatePlan({
      steps: Array.from({ length: 9 }, () => ({
        tool: "memory.recall",
        input: { query: "اختبار" },
      })),
    }, "test", "fallback")).toBeNull();
  });

  it("derives tool risk from the registry and accepts a fully valid plan", () => {
    const plan = validatePlan({
      title: "خطة",
      intent: "web_search",
      steps: [{ tool: "web.search", input: { query: "x" }, risk: "safe" }],
    }, "test", "fallback");
    expect(plan).not.toBeNull();
    expect(plan!.steps.find((step) => step.tool === "web.search")?.risk).toBe("external");
  });

  it("returns null when nothing valid remains", () => {
    expect(validatePlan({ steps: [{ tool: "shell.exec" }] }, "test", "x")).toBeNull();
    expect(validatePlan("not json", "test", "x")).toBeNull();
  });
});
