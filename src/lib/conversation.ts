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

const TASK_SIGNALS = [
  "ماذا تتذكر",
  "ماذا تعرف عن",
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

const ACTION_VERBS = [
  "اقرا",
  "اقرأ",
  "اعرض",
  "افتح",
  "حلل",
  "حلّل",
  "ابحث",
  "فتش",
  "قارن",
  "دقق",
  "انشئ",
  "أنشئ",
  "اكتب",
  "احفظ",
  "لخص",
  "احسب",
  "استخرج",
  "راجع",
  "نفذ",
  "شغل",
  "ارسل",
  "رتب",
  "صنف",
];

/**
 * Conversational turns must never be converted into executable task plans.
 * Strong capability/identity questions take precedence over domain keywords.
 */
export function isConversationalRequest(command: string): boolean {
  const normalized = normalizeArabic(command);
  if (!normalized) return true;

  if (mentions(normalized, CAPABILITY_QUESTIONS)) return true;

  if (mentions(normalized, TASK_SIGNALS)) return false;

  // Generic action verbs are task intent only when the user actually asks
  // for an operation; questions and explanations remain conversational.
  const questionLike =
    /^(هل|ما|ماذا|لماذا|كيف|من|متى|اين|اي|كم)\b/u.test(normalized) ||
    /[؟?]/u.test(command);
  if (questionLike) return true;

  return !mentions(normalized, ACTION_VERBS);
}

export function localConversationReply(command: string): string {
  const normalized = normalizeArabic(command);
  const isGreeting = mentions(normalized, GREETINGS);
  const asksAboutCapabilities = mentions(normalized, CAPABILITY_QUESTIONS);

  const introduction =
    "أنا سند، مساعدك الرقمي لإدارة المهام والمعلومات. أستطيع تخطيط مهام مثل فحص ملفات مساحة العمل، وتحليل البيانات، وتنظيم التقارير، والتعامل مع البريد المحلي، والذاكرة. البحث عبر الإنترنت والاتصالات الخارجية لا تعمل تلقائياً؛ تبقى خاضعة لسياسة الأمان وموافقتك. النموذج اللغوي يخطط أو يجيب فقط، ولا يملك صلاحية تنفيذ الأدوات.";

  if (asksAboutCapabilities) {
    return introduction;
  }

  if (isGreeting) {
    return `وعليكم السلام ورحمة الله، أهلاً بك.\n\n${introduction}`;
  }

  return "وصلني سؤالك بوصفه محادثة عامة، ولم أنشئ مهمة أو أشغّل أي أداة. هذه النسخة المحلية تستطيع الإجابة عن التعريف والقدرات الأساسية؛ للإجابة عن الأسئلة المعرفية المفتوحة، فعّل موافقة النموذج الخارجي لهذا الطلب فقط إذا كان المزوّد مهيأً.";
}
