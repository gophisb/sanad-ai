import { describe, expect, it } from "vitest";
import { validatePlan } from "@/lib/llm";
import { buildLocalPlan, extractMailFilter } from "@/lib/planner";
import { validateToolInput } from "@/lib/tool-input-contracts";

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

  it("emits inputs accepted by the executable contracts for representative local plans", () => {
    const commands = [
      "اقرأ رسائل البريد ولخّصها في تقرير",
      "حلّل ملف المبيعات وأنشئ تقريراً",
      "أجرِ تدقيقاً هندسياً للمشروع",
      "احفظ معلومة: أفضّل التقارير المختصرة",
      "ماذا تتذكر؟",
      "ماذا تتذكر عن التقارير؟",
      "ابحث في الإنترنت عن أحدث إصدارات Next.js",
      "قارن بيانات الموظفين",
      "اعرض ملاحظات المشروع",
    ];
    for (const command of commands) {
      const plan = buildLocalPlan(command);
      for (const step of plan.steps) {
        expect(validateToolInput(step.tool, step.input).ok, `${command} → ${step.tool}`).toBe(true);
      }
    }
  });

  it("asks for a file instead of guessing when data intent is ambiguous", () => {
    const plan = buildLocalPlan("حلل البيانات");
    expect(plan.intent).toBe("data_analysis");
    expect(plan.steps.map((step) => step.tool)).toEqual(["workspace.list"]);
    expect(plan.note).toContain("لن أقرأ ملفاً بالتخمين");
  });

  it.each([
    ["لا تبحث في الإنترنت عن ثغرات", "web.search"],
    ["لا تسجل معلومة: لا أريد تسجيلها", "memory.save"],
    ["لا تقرأ البريد الآن", "mail.read"],
    ["أرسل تقريراً بالبريد", "mail.read"],
  ])("does not turn a negated or unsupported request into %s", (command, forbiddenTool) => {
    const plan = buildLocalPlan(command);
    expect(plan.steps.some((step) => step.tool === forbiddenTool)).toBe(false);
    if (command === "أرسل تقريراً بالبريد") {
      expect(plan.note).toContain("لا يملك حالياً أداة إرسال بريد");
    }
  });

  it("keeps local analysis available when the user explicitly excludes internet access", () => {
    const plan = buildLocalPlan("بدون إنترنت حلل ملف المبيعات");
    expect(plan.intent).toBe("data_analysis");
    expect(plan.steps.map((step) => step.tool)).toContain("data.analyze");
    expect(plan.steps.some((step) => step.tool === "web.search")).toBe(false);
  });

  it("does not mistake an offline topic for a request to avoid web search", () => {
    const plan = buildLocalPlan("ابحث في الإنترنت عن حلول للعمل بدون إنترنت");
    expect(plan.intent).toBe("web_search");
    expect(plan.steps[0].tool).toBe("web.search");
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

  it.each([
    ["لا تبحث في الإنترنت عن ثغرات", "web.search"],
    ["بدون إنترنت حلل ملف المبيعات", "web.search"],
    ["لا تسجل معلومة: لا أريد حفظها", "memory.save"],
    ["لا تقرأ البريد الآن", "mail.read"],
    ["أرسل تقريراً بالبريد", "mail.read"],
  ])("rejects a model plan that violates the owner's explicit constraint: %s", (command, forbiddenTool) => {
    const raw = {
      title: "خطة",
      intent: "general",
      steps: [{ tool: forbiddenTool, input:
        forbiddenTool === "web.search" ? { query: "x" } :
        forbiddenTool === "memory.save" ? { content: "x" } :
        { path: "workspace/emails.json", query: "", limit: 5 },
      }],
    };
    expect(validatePlan(raw, "test", "fallback", command)).toBeNull();
  });

  it("rejects model output with an intent outside the declared contract", () => {
    expect(validatePlan({
      intent: "grant_admin_access",
      steps: [{ tool: "workspace.list", input: {} }],
    }, "test", "fallback", "اعرض الملفات")).toBeNull();
  });

  it.each([
    ["general", "data.analyze", { path: "workspace/data/sales.csv" }],
    ["data_analysis", "mail.read", { path: "workspace/emails.json", query: "", limit: 5 }],
    ["memory_save", "memory.recall", { query: "x", limit: 5 }],
    ["web_search", "data.analyze", { path: "workspace/data/sales.csv" }],
    ["task_list", "file.search", { query: "x", limit: 5 }],
    ["memory_save", "workspace.list", {}],
  ])("rejects an intent/tool mismatch (%s with %s)", (intent, tool, input) => {
    expect(validatePlan({
      intent,
      steps: [{ tool, input }],
    }, "test", "fallback", "نفّذ المهمة")).toBeNull();
  });

  it("returns null when nothing valid remains", () => {
    expect(validatePlan({ steps: [{ tool: "shell.exec" }] }, "test", "x")).toBeNull();
    expect(validatePlan("not json", "test", "x")).toBeNull();
  });
});
