import { mentions, normalizeArabic } from "@/lib/arabic";

const CAPABILITY_QUESTIONS = [
  "من انت",
  "عرف بنفسك",
  "عرفني بنفسك",
  "ما المهام التي تستطيع",
  "ما الذي تستطيع مساعدتي",
  "ماذا تستطيع",
  "كيف تعمل",
  "هل تستطيع",
  "هل يمكنك",
  "هل تقدر",
  "هل انت مساعد",
  "ما هي قدراتك",
  "ما مهامك",
];

const GREETINGS = [
  "السلام عليكم",
  "مرحبا",
  "اهلا",
  "صباح الخير",
  "مساء الخير",
  "hello",
  "hi",
];

const TASK_QUERY_SIGNALS = [
  "ما اخر الايميلات",
  "اخر الايميلات",
  "اخر رسائل البريد",
  "ما اخر رسائل البريد",
  "اعرض البريد",
  "اعرض رسائل البريد",
  "افتح البريد",
  "افتح صندوق الوارد",
  "اعرض صندوق الوارد",
  "اقرا البريد",
  "اقرا رسائل البريد",
  "اقرا صندوق الوارد",
  "لخص البريد",
  "لخص رسائل البريد",
  "راجع البريد",
  "حلل ملف",
  "حلل بيانات",
  "حلل البيانات",
  "حلل المبيعات",
  "حلل csv",
  "حلل json",
  "قارن المبيعات",
  "قارن البيانات",
  "قارن الموظفين",
  "قارن المنتجات",
  "قارن الفريق",
  "احسب متوسط",
  "read emails",
  "show inbox",
  "open inbox",
  "المهام السابقه",
  "اخر المهام",
  "اعرض المهام",
  "ماذا تتذكر",
  "ماذا تعرف عني",
];

const TASK_SIGNALS = [
  "ماذا تتذكر",
  "ماذا تعرف عني",
  "احفظ معلومه",
  "سجل معلومه",
  "خزن معلومه",
  "اضف الى الذاكره",
  "المهام السابقه",
  "اخر المهام",
  "اعرض المهام",
  "اقرا رسائل البريد",
  "اقرا البريد",
  "افتح صندوق الوارد",
  "اعرض صندوق الوارد",
  "لخص رسائل البريد",
  "ابحث في الانترنت",
  "ابحث على الانترنت",
  "بحث في الانترنت",
  "تدقيق هندسي",
  "تدقيقا هندسيا",
  "تدقيق المشروع",
  "جردا للمشروع",
  "جرد المشروع",
  "معمار المشروع",
  "بنيه المشروع",
  "تحليل بيانات",
  "ابحث في الملفات",
  "ابحث داخل الملفات",
  "فتش في الملفات",
  "اعرض ملاحظات",
  "راجع ملاحظات",
  "راجع ملف",
  "راجع ملفات",
  "اقرا الملف",
  "افتح الملف",
  "حلل الملف",
  "انشئ تقرير",
  "اكتب تقرير",
];

/**
 * Conversational turns must never be converted into executable task plans.
 * Strong capability/identity questions take precedence over domain keywords.
 */
export function isConversationalRequest(command: string): boolean {
  const normalized = normalizeArabic(command);
  if (!normalized) return true;

  if (mentions(normalized, CAPABILITY_QUESTIONS)) return true;

  if (mentions(normalized, TASK_QUERY_SIGNALS)) return false;

  // A question mark on a noun phrase is ambiguous, not an execution command.
  // Keep it conversational unless the user also used an explicit action verb.
  const explicitActionPrefixes = ["اجر", "نفذ", "ابدأ", "ابدا", "قم", "ابحث", "بحث", "فتش", "حلل", "اقرا", "افتح", "اعرض", "احفظ", "سجل", "خزن", "اضف", "انشئ", "اكتب", "راجع", "قارن", "احسب", "لخص"];
  const explicitAction = explicitActionPrefixes.some((action) => {
    const normalizedAction = normalizeArabic(action);
    return normalized === normalizedAction || normalized.startsWith(`${normalizedAction} `);
  });
  if (/[؟?]/u.test(command) && !explicitAction) return true;

  // A leading interrogative is a question; imperative verbs above still route
  // to tasks even when the user adds a question mark at the end.
  const questionPrefixes = ["هل", "ما", "ماذا", "لماذا", "كيف", "من", "متى", "اين", "اي", "كم"];
  const questionLike = questionPrefixes.some(
    (question) => normalized === question || normalized.startsWith(`${question} `),
  );
  if (questionLike) return true;

  if (mentions(normalized, TASK_SIGNALS)) return false;

  // Unknown or unsupported requests stay conversational; they must not fall
  // through to the planner's legacy workspace-scan fallback.
  return true;
}

export function localConversationReply(command: string): string {
  const normalized = normalizeArabic(command);
  const isGreeting = mentions(normalized, GREETINGS);
  const asksAboutCapabilities = mentions(normalized, CAPABILITY_QUESTIONS);

  const introduction =
    "أنا سند، مساعدك الرقمي لتخطيط المهام وفحص ملفات مساحة العمل وتحليل البيانات وتنظيم التقارير والتعامل مع البريد المحلي والذاكرة. لا أنفّذ إجراءً حساساً ولا أتصل بالإنترنت أو بخدمة خارجية تلقائياً؛ وتظل الصلاحيات والتنفيذ محكومة بسياسة الأمان وموافقتك، والنموذج اللغوي لا يملك صلاحية تشغيل الأدوات.";

  if (asksAboutCapabilities) {
    return introduction;
  }

  if (isGreeting) {
    return `وعليكم السلام ورحمة الله، أهلاً بك.\n\n${introduction}`;
  }

  return "وصلني سؤالك بوصفه محادثة عامة، ولم أنشئ مهمة أو أشغّل أي أداة. هذه النسخة المحلية تستطيع الإجابة عن التعريف والقدرات الأساسية؛ للإجابة عن الأسئلة المعرفية المفتوحة، فعّل موافقة النموذج الخارجي لهذا الطلب فقط إذا كان المزوّد مهيأً.";
}
