import { describe, expect, it } from "vitest";
import { isConversationalRequest, localConversationReply } from "@/lib/conversation";

describe("conversation routing", () => {
  it("routes greetings and self-introduction requests to conversation", () => {
    expect(
      isConversationalRequest(
        "رسالة مرحباً سند. عرّف بنفسك في جملتين، واذكر ما المهام التي تستطيع مساعدتي فيها.",
      ),
    ).toBe(true);
    expect(isConversationalRequest("السلام عليكم، كيف حالك؟")).toBe(true);
    expect(isConversationalRequest("ما عاصمة الجزائر؟")).toBe(true);
    expect(isConversationalRequest("هل تستطيع قراءة رسائل البريد؟")).toBe(true);
    expect(isConversationalRequest("ما معنى البريد الإلكتروني؟")).toBe(true);
    expect(isConversationalRequest("بريد")).toBe(true);
    expect(isConversationalRequest("رسائل البريد")).toBe(true);
    expect(isConversationalRequest("مبيعات")).toBe(true);
    expect(isConversationalRequest("بيانات")).toBe(true);
    expect(isConversationalRequest("حلل الفكرة التالية")).toBe(true);
    expect(isConversationalRequest("قارن بين فكرتين")).toBe(true);
    expect(isConversationalRequest("ماذا تعرف عن الذكاء الاصطناعي؟")).toBe(true);
  });

  it("keeps explicit operational requests on the task engine", () => {
    expect(isConversationalRequest("اقرأ رسائل البريد ولخّصها في تقرير")).toBe(false);
    expect(isConversationalRequest("افتح صندوق الوارد")).toBe(false);
    expect(isConversationalRequest("حلل بيانات الموظفين")).toBe(false);
    expect(isConversationalRequest("حلل ملف المبيعات")).toBe(false);
    expect(isConversationalRequest("قارن المبيعات حسب المنطقة")).toBe(false);
    expect(isConversationalRequest("ما آخر الإيميلات؟")).toBe(false);
    expect(isConversationalRequest("آخر الإيميلات")).toBe(false);
    expect(isConversationalRequest("ماذا تعرف عني؟")).toBe(false);
    expect(isConversationalRequest("حلّل ملف المبيعات وأنشئ تقريراً")).toBe(false);
    expect(isConversationalRequest("اعرض ملاحظات المشروع")).toBe(false);
    expect(isConversationalRequest("ابحث في الإنترنت عن أحدث إصدارات Next.js")).toBe(false);
  });

  it("keeps unsupported writing requests out of the legacy task fallback", () => {
    expect(isConversationalRequest("اكتب رسالة شكر قصيرة")).toBe(true);
    expect(isConversationalRequest("اشرح الفرق بين الوكيل والمساعد")).toBe(true);
    expect(isConversationalRequest("ارسل رسالة شكر قصيرة")).toBe(true);
    expect(isConversationalRequest("احسب 2 + 2")).toBe(true);
  });

  it("answers capability questions locally without implying tool execution", () => {
    const reply = localConversationReply(
      "عرّف بنفسك واذكر ما المهام التي تستطيع مساعدتي فيها",
    );
    expect(reply).toContain("أنا سند");
    expect(reply).toContain("موافقتك");
    expect(reply).toContain("لا يملك صلاحية تشغيل الأدوات");
  });
});

describe("punctuation-safe Arabic command routing", () => {
  it.each([
    ["أجرِ تدقيقاً هندسياً للمشروع", false],
    ["أجرِ تدقيقاً هندسياً للمشروع؟", false],
    ["نفّذ تدقيق المشروع؟", false],
    ["ابدأ جرد المشروع؟", false],
    ["ابحث في الإنترنت عن أحدث إصدارات Next.js؟", false],
    ["ابحث على الإنترنت عن توثيق TypeScript؟", false],
    ["بحث في الإنترنت عن سياسة الخصوصية؟", false],
    ["ابحث في الملفات عن عقد المشروع؟", false],
    ["فتش في الملفات عن README؟", false],
    ["حلل بيانات الموظفين؟", false],
    ["حلل ملف المبيعات؟", false],
    ["اقرأ رسائل البريد؟", false],
    ["افتح صندوق الوارد؟", false],
    ["اعرض المهام السابقة؟", false],
    ["احفظ معلومة: أفضل التقارير المختصرة؟", false],
    ["أنشئ تقريراً عن نتائج التحليل؟", false],
    ["راجع ملف ARCHITECTURE.md؟", false],
    ["اعرض ملاحظات المشروع؟", false],
    ["قارن المبيعات حسب المنطقة؟", false],
    ["احسب متوسط المبيعات؟", false],
    ["هل تستطيع تدقيق المشروع؟", true],
    ["هل يمكنك البحث في الإنترنت؟", true],
    ["هل تقدر قراءة البريد؟", true],
    ["ما معنى التدقيق الهندسي؟", true],
    ["ما المقصود بجرد المشروع؟", true],
    ["كيف يعمل البحث في الإنترنت؟", true],
    ["لماذا يحتاج التدقيق إلى موافقة؟", true],
    ["ما عاصمة الجزائر؟", true],
    ["اشرح لي بنية المشروع؟", true],
    ["هل أنت مساعد قادر على تحليل البيانات؟", true],
    ["تدقيق هندسي؟", false],
    ["ابحث؟", true],
  ])("%s → conversational=%s", (command, expected) => {
    expect(isConversationalRequest(command)).toBe(expected);
  });
});
