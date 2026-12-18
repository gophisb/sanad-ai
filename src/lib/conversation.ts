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
  "ما اخر رسائل البريد",
  "اعرض البريد",
  "افتح صندوق الوارد",
  "اعرض صندوق الوارد",
  "اقرا البريد",
  "اقرا رسائل البريد",
  "لخص رسائل البريد",
  "المهام السابقه",
  "اخر المهام",
  "اعرض المهام",
  "ماذا تتذكر",
  "ماذا تعرف عني",
  "ماذا تعرف عن تفضيلاتي",
];

const TASK_SIGNALS = [
  "ماذا تتذكر",
  "ماذا تعرف عني",
  "احفظ معلومه",
  "سجل معلومه",
  "خزن",
  "اضف الى الذاكره",
  "المهام السابقه",
  "اخر المهام",
  "اعرض المهام",
  "اقرا رسائل البريد",
  "رسائل البريد",
  "بريد",
  "ايميل",
  "ايميلات",
  "صندوق الوارد",
  "mail",
  "inbox",
  "email",
  "ابحث في الانترنت",
  "ابحث على الانترنت",
  "بحث في الانترنت",
  "جوجل",
  "google",
  "ويب",
  "تدقيق هندسي",
  "تدقيق المشروع",
  "جرد المشروع",
  "معمار",
  "حلل",
  "تحليل بيانات",
  "احصائيات",
  "مبيعات",
  "قارن",
  "مقارنه",
  "ابحث في الملفات",
  "ابحث داخل الملفات",
  "فتش في الملفات",
  "اعرض ملاحظات",
  "راجع ملاحظات",
  "راجع ملف",
  "راجع ملفات",
  "اعرض الملفات",
  "اعرض المستندات",
  "اقرا الملف",
  "اقرأ الملف",
  "افتح الملف",
  "حلل الملف",
  "انشئ تقرير",
  "اكتب تقرير",
  "احسب",
  "استخرج",
  "نفذ",
  "شغل",
  "ارسل",
  "احفظ الملف",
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

  const questionLike =
    /^(هل|ما|ماذا|لماذا|كيف|من|متى|اين|اي|كم)\b/u.test(normalized) ||
    /[؟?]/u.test(command);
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
