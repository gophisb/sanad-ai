import { firstLine, mentions, normalizeArabic, slugify } from "@/lib/arabic";
import { logEvent, logEventStrict } from "@/lib/audit";
import { cloudModelRequestInfo, providerInfo, planWithProvider, resolveProvider } from "@/lib/llm";
import { listWorkspaceFiles, type FileEntry } from "@/lib/paths";
import { installedSearchDestination } from "@/lib/tools/web";
import { getPolicy } from "@/lib/policy";
import type { Plan, PlannedStep } from "@/lib/types";

/* ------------------------------------------------------------------ *
 * LOCAL PLANNER — deterministic, offline, no external dependency.
 * It is the default brain. An LLM provider can replace it at any time.
 * ------------------------------------------------------------------ */

const KEYWORDS = {
  recall: ["ماذا تتذكر", "ماذا تعرف", "ما الذي تعرفه", "استرجع", "تذكر لي", "ذاكرتك", "recall"],
  memorySave: ["احفظ", "سجل معلومه", "خزن", "اضف الى الذاكره", "remember"],
  projectAudit: ["تدقيق", "جرد", "معمار", "هندسي", "بنيه المشروع", "audit", "architecture"],
  web: ["ابحث", "بحث", "انترنت", "الانترنت", "جوجل", "google", "ويب", "search"],
  mail: ["بريد", "رسائل", "رساله", "ايميل", "ايميلات", "صندوق", "mail", "inbox", "email"],
  data: ["حلل", "تحليل", "احصاء", "احصائيات", "بيانات", "ارقام", "متوسط", "مبيعات", "csv", "json", "جدول", "analyze"],
  report: ["تقرير", "لخص", "ملخص", "وثيقه", "تقريرا", "report", "summary"],
  taskList: ["المهام السابقه", "اخر المهام", "المهام الاخيره", "سجل المهام", "قائمه المهام", "اعرض المهام", "مهامي", "task list"],
  fileVerb: ["ابحث", "فتش", "بحث", "دور على"],
  fileScope: ["الملفات", "ملفات", "المستندات", "الوثائق", "مساحه العمل", "الملاحظات", "files"],
  internet: ["انترنت", "الانترنت", "ويب", "جوجل", "google", "online", "اونلاين"],
  compare: ["قارن", "مقارنه", "حسب", "توزيع", "وزع", "compare"],
  compareSubject: ["موظف", "فريق", "منطقه", "منتج"],
} as const;

const FILE_HINTS: { match: string[]; keywords: string[] }[] = [
  { match: ["sales", "مبيعات", "بيع"], keywords: ["مبيعات", "المبيعات", "بيع", "ايرادات", "sales"] },
  { match: ["emails", "mail", "بريد", "رسائل"], keywords: ["بريد", "البريد", "رسائل", "ايميل", "ايميلات", "mail"] },
  { match: ["notes", "ملاحظات"], keywords: ["ملاحظات", "مذكرات", "notes"] },
  { match: ["tasks", "مهام"], keywords: ["مهام", "المهام", "tasks"] },
  { match: ["employees", "موظف"], keywords: ["موظف", "الموظفين", "فريق", "employees"] },
];

function baseName(file: FileEntry): string {
  return (file.path.split("/").pop() ?? "").replace(/\.[^.]+$/, "");
}

export function pickFile(
  files: FileEntry[],
  normalizedCommand: string,
  exts: string[],
  preferred: string[] = [],
  strict = false,
): FileEntry | null {
  const candidates = files.filter(
    (file) => exts.includes(file.ext) && !file.path.includes("outputs/"),
  );
  if (candidates.length === 0) return null;

  const explicit = candidates.find((file) => {
    const normalizedBase = normalizeArabic(baseName(file));
    return normalizedBase.length > 2 && normalizedCommand.includes(normalizedBase);
  });
  if (explicit) return explicit;

  for (const hint of FILE_HINTS) {
    if (!mentions(normalizedCommand, hint.keywords)) continue;
    const match = candidates.find((file) =>
      hint.match.some((needle) => file.path.toLowerCase().includes(needle.toLowerCase())),
    );
    if (match) return match;
  }

  for (const name of preferred) {
    const match = candidates.find((file) => file.path.toLowerCase().includes(name));
    if (match) return match;
  }

  if (strict) return null;
  if (candidates.length === 1) return candidates[0];
  return candidates.find((file) => file.ext === ".csv") ?? candidates[0];
}

function extractQuery(command: string): string {
  return command
    .replace(/^\s*(ابحث|بحث|فتش|ابحثي|search|google)\s*/iu, "")
    .replace(/(في|على|عبر)\s+(ال)?([اإأ]نترنت|ويب|جوجل|غوغل)/gu, " ")
    .replace(/\b(on the web|online)\b/gi, " ")
    .replace(/^\s*(عن|حول|بخصوص|لي|من فضلك)\s+/u, "")
    .replace(/[؟?!،,:]/g, " ")
    .replace(/\.(\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Mail filter: only explicit markers produce a filter; otherwise read the whole inbox. */
export function extractMailFilter(command: string): string {
  const parts: string[] = [];
  if (normalizeArabic(command).includes("عاجل")) parts.push("عاجل");
  const match = command.match(/(?:^|\s)(?:من|عن|بخصوص|حول)\s+(.+)$/u);
  if (match && !/^فضلك/u.test(match[1].trim())) {
    const cleaned = match[1]
      .replace(/[؟?!،,:]/g, " ")
      .replace(/\.(\s|$)/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (cleaned.length > 0) parts.push(cleaned);
  }
  return parts.join(" ");
}

const CLARIFY_NOTE =
  "طلبك عام؛ عرضتُ محتويات مساحة العمل فقط دون قراءة أي ملف. حدّد ما تريد، مثل: «حلّل ملف المبيعات»، «قارن المبيعات حسب المنطقة»، «ابحث في الملفات عن …»، «اقرأ رسائل البريد»، أو «اعرض المهام السابقة».";

/** Detect explicit negation so keywords do not turn a refusal into an action. */
function hasNegatedWebIntent(command: string): boolean {
  return (
    /(?:^|\s)(?:لا|لم|لن)\s+(?:ابحث|تبحث|اتصل|تتصل|استخدم|تستخدم)(?:\s|$).*(?:انترنت|ويب|جوجل|غوغل)/u.test(command) ||
    /^(?:بدون|دون)\s+(?:(?:اتصال|استخدام)\s+)?(?:بال)?(?:ال)?انترنت(?:\s|$)/u.test(command)
  );
}

function hasNegatedMemorySave(command: string): boolean {
  return /(?:^|\s)(?:لا|لم|لن)\s+(?:تحفظ|احفظ|تسجل|سجل|تخزن|خزن)(?:\s|$)/u.test(command);
}

function hasNegatedMailRead(command: string): boolean {
  return /(?:^|\s)(?:لا|لم|لن)\s+(?:تقرا|اقرا|تفتح|افتح)(?:\s|$).*(?:بريد|رسائل|ايميل|صندوق)/u.test(command);
}

function requestsMailSend(command: string): boolean {
  return mentions(command, ["ارسل", "ترسل", "ارسال", "ابعث", "بعث"]) &&
    mentions(command, [...KEYWORDS.mail]);
}

function clarificationPlan(command: string, note: string): Plan {
  return {
    title: `طلب يحتاج توضيحاً: ${firstLine(command, 50)}`,
    intent: "general",
    summary: note,
    steps: [{
      title: "جرد مساحة العمل",
      description: "عرض أسماء الملفات المتاحة فقط دون قراءة ملفات أو تنفيذ إجراء غير مدعوم.",
      tool: "workspace.list",
      input: {},
    }],
    planner: "local",
    note,
  };
}

/** Query for file.search: the phrase after «عن», otherwise the command minus verb and scope. */
export function extractFileQuery(command: string): string {
  const about = command.match(/(?:^|\s)(?:عن|بخصوص|حول)\s+(.+)$/u);
  const raw = about
    ? about[1]
    : command
        .replace(/^\s*(ابحث|فتش|بحث)\s*/u, "")
        .replace(/(في|داخل)\s+(ال)?(ملفات|مستندات|وثائق|ملاحظات|مساحة العمل|مساحه العمل)/gu, " ");
  return raw
    .replace(/[؟?!،,:«»"]/g, " ")
    .replace(/\.(\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Hints for data.compare: «حسب X» → groupBy, «قارن Y» → metric. */
export function extractCompareHints(command: string): { groupBy: string; metric: string } {
  const by = command.match(/(?:حسب|بحسب|لكل)\s+([^\s،,؟?.]+)/u);
  const metric = command.match(/(?:قارن|مقارنة|مقارنه)\s+([^\s،,؟?.]+)/u);
  return { groupBy: by?.[1] ?? "", metric: metric?.[1] ?? "" };
}

function extractMemoryContent(command: string): string {
  const separator = command.search(/[:：]/);
  if (separator !== -1) return command.slice(separator + 1).trim();
  return command
    .replace(/^(احفظ|سجل|خزن|اضف)\s*(لي|معلومه|معلومة|هذه|هذا)?\s*/u, "")
    .trim();
}

function reportTitle(command: string): string {
  const cleaned = command.replace(/^(اريد|أريد|من فضلك|لو سمحت|please)\s*/i, "").trim();
  const line = firstLine(cleaned, 70);
  return line.length > 0 ? `تقرير: ${line}` : "تقرير COMMANDER AI";
}

function outputPath(command: string): string {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  return `workspace/outputs/${slugify(command)}-${stamp}.md`;
}

export function buildLocalPlan(command: string): Plan {
  const normalized = normalizeArabic(command);
  const files = listWorkspaceFiles();
  const steps: PlannedStep[] = [];
  const title = reportTitle(command);
  const wantsReport = mentions(normalized, [...KEYWORDS.report]);

  const pushReport = () => {
    steps.push({
      title: "إنشاء التقرير",
      description: "تجميع نتائج الخطوات السابقة في تقرير Markdown وحفظه في قاعدة البيانات.",
      tool: "report.create",
      input: { title },
    });
    steps.push({
      title: "حفظ التقرير كملف",
      description: "كتابة التقرير داخل المجلد المسموح workspace/outputs بعد موافقة المالك.",
      tool: "file.write",
      input: { path: outputPath(command) },
    });
  };

  if (mentions(normalized, [...KEYWORDS.recall])) {
    const query = extractQuery(
      command
        .replace(/^(ماذا|ما)\s+(تتذكر|تعرف)/u, "")
        .replace(/^\s*(عن|حول|بخصوص)\s+/u, "")
        .trim(),
    );
    steps.push({
      title: "استرجاع من الذاكرة",
      description: "البحث في الذاكرة طويلة الأمد عن المعلومات المطابقة.",
      tool: "memory.recall",
      input: { query: query.length > 2 ? query : "", limit: 10 },
    });
    return {
      title: `استرجاع ذاكرة: ${firstLine(command, 50)}`,
      intent: "memory_recall",
      summary: "استرجاع المعلومات المحفوظة من الذاكرة طويلة الأمد.",
      steps,
      planner: "local",
    };
  }

  if (mentions(normalized, [...KEYWORDS.memorySave]) && !hasNegatedMemorySave(normalized)) {
    const content = extractMemoryContent(command);
    steps.push({
      title: "حفظ المعلومة في الذاكرة",
      description: "إضافة المعلومة إلى الذاكرة طويلة الأمد مع تصنيفها.",
      tool: "memory.save",
      input: { content: content || command, kind: "fact" },
    });
    return {
      title: `حفظ في الذاكرة: ${firstLine(content || command, 50)}`,
      intent: "memory_save",
      summary: "حفظ معلومة يوافق عليها المالك في الذاكرة.",
      steps,
      planner: "local",
    };
  }

  if (mentions(normalized, [...KEYWORDS.taskList])) {
    steps.push({
      title: "عرض المهام السابقة",
      description: "قراءة سجل المهام الدائم وحالاتها (دون أي وصول للملفات).",
      tool: "task.list",
      input: { limit: 10 },
    });
    return {
      title: "المهام السابقة",
      intent: "task_list",
      summary: "عرض آخر المهام وحالاتها من السجل الدائم.",
      steps,
      planner: "local",
    };
  }

  if (
    mentions(normalized, [...KEYWORDS.fileVerb]) &&
    mentions(normalized, [...KEYWORDS.fileScope]) &&
    !mentions(normalized, [...KEYWORDS.internet])
  ) {
    const query = extractFileQuery(command);
    steps.push({
      title: "بحث داخل الملفات",
      description: "البحث عن العبارة في الملفات المسموحة للقراءة فقط.",
      tool: "file.search",
      input: { query, limit: 30 },
    });
    steps.push({
      title: "إنشاء التقرير",
      description: "تجميع نتائج البحث في تقرير منظم.",
      tool: "report.create",
      input: { title },
    });
    if (wantsReport) {
      steps.push({
        title: "حفظ التقرير كملف",
        description: "حفظ التقرير في المجلد المسموح بعد موافقة المالك.",
        tool: "file.write",
        input: { path: outputPath(command) },
      });
    }
    return {
      title: `بحث في الملفات: ${firstLine(query || command, 50)}`,
      intent: "file_search",
      summary: `البحث عن «${query}» داخل الملفات المسموحة ثم إعداد تقرير بالنتائج.`,
      steps,
      planner: "local",
    };
  }

  if (
    mentions(normalized, [...KEYWORDS.compare]) &&
    (mentions(normalized, [...KEYWORDS.data]) || mentions(normalized, [...KEYWORDS.compareSubject]))
  ) {
    const target = pickFile(files, normalized, [".csv", ".json"], [], true);
    if (target) {
      const hints = extractCompareHints(command);
      steps.push({
        title: "جرد مساحة العمل",
        description: "تحديد ملف البيانات المناسب للمقارنة.",
        tool: "workspace.list",
        input: {},
      });
      steps.push({
        title: `مقارنة ${target.path}`,
        description: "تجميع البيانات حسب الفئة ومقارنة العدد والمجموع والمتوسط والنسبة.",
        tool: "data.compare",
        input: { path: target.path, groupBy: hints.groupBy, metric: hints.metric },
      });
      pushReport();
      return {
        title: `مقارنة بيانات: ${firstLine(command, 50)}`,
        intent: "data_compare",
        summary: `مقارنة ${target.path}${hints.groupBy ? ` حسب «${hints.groupBy}»` : ""} ثم إعداد تقرير بالنتائج.`,
        steps,
        planner: "local",
      };
    }
  }

  if (mentions(normalized, [...KEYWORDS.projectAudit])) {
    steps.push({
      title: "تدقيق بنية المشروع",
      description: "جرد ملفات المشروع الأساسية وحساب أحجامها وأسطرها.",
      tool: "project.audit",
      input: {},
    });
    pushReport();
    return {
      title: `تدقيق هندسي: ${firstLine(command, 50)}`,
      intent: "project_audit",
      summary: "جرد هندسي لملفات المشروع يتبعه تقرير قابل للحفظ.",
      steps,
      planner: "local",
    };
  }

  if (mentions(normalized, [...KEYWORDS.web]) && !hasNegatedWebIntent(normalized)) {
    const query = extractQuery(command);
    const destination = installedSearchDestination();
    steps.push({
      title: "بحث في الإنترنت",
      description: destination
        ? `ستُرسل عبارة البحث «${query || command}» إلى ${destination.label} (${destination.host})؛ لن يُرسل محتوى ملفات مساحة العمل.`
        : "لا يوجد مزوّد بحث مهيأ؛ لن يحدث اتصال خارجي حتى تهيئة مزوّد وتفعيل الإنترنت.",
      tool: "web.search",
      input: { query: query.length > 0 ? query : command, limit: 5 },
    });
    pushReport();
    return {
      title: `بحث: ${firstLine(query || command, 50)}`,
      intent: "web_search",
      summary: "بحث خارجي محكوم بموافقة المالك، ثم تقرير بالنتائج.",
      steps,
      planner: "local",
    };
  }

  if (requestsMailSend(normalized)) {
    return clarificationPlan(
      command,
      "فهمت أنك تريد إرسال بريد، لكن سند لا يملك حالياً أداة إرسال بريد. لم أقرأ صندوق البريد ولم أرسل شيئاً.",
    );
  }

  if (mentions(normalized, [...KEYWORDS.mail]) && !hasNegatedMailRead(normalized)) {
    const query = extractMailFilter(command);
    steps.push({
      title: "قراءة صندوق البريد المحلي",
      description: "قراءة ملف الرسائل التجريبي واستخراج المطابق لعبارة البحث.",
      tool: "mail.read",
      input: { path: "workspace/emails.json", query, limit: 20 },
    });
    pushReport();
    return {
      title: `مراجعة بريد: ${firstLine(query || command, 50)}`,
      intent: "mail",
      summary: "قراءة الرسائل من الملف المحلي ثم إعداد تقرير بها.",
      steps,
      planner: "local",
    };
  }

  if (mentions(normalized, [...KEYWORDS.data])) {
    const target = pickFile(files, normalized, [".csv", ".json"], [], true);
    steps.push({
      title: "جرد مساحة العمل",
      description: "تحديد ملف البيانات المناسب للتحليل.",
      tool: "workspace.list",
      input: {},
    });
    if (target) {
      steps.push({
        title: `تحليل ${target.path}`,
        description: "قراءة ملف البيانات واستخراج الإحصاءات والأنماط.",
        tool: "data.analyze",
        input: { path: target.path },
      });
    } else {
      return {
        title: `تحليل بيانات بانتظار تحديد الملف: ${firstLine(command, 50)}`,
        intent: "data_analysis",
        summary: "فهم سند أن المطلوب تحليل بيانات، لكنه لم يحدد ملفاً بعينه؛ لن يقرأ ملفاً بالتخمين.",
        steps: [
          {
            title: "عرض ملفات مساحة العمل",
            description: "عرض أسماء الملفات المتاحة فقط حتى يحدد المالك ملف البيانات المقصود.",
            tool: "workspace.list",
            input: {},
          },
        ],
        planner: "local",
        note: "لم أتمكن من تحديد ملف البيانات بثقة. حدّد اسم الملف أو اطلب «حلّل ملف المبيعات» أو «حلّل بيانات الموظفين». لن أقرأ ملفاً بالتخمين.",
      };
    }
    pushReport();
    return {
      title: `تحليل بيانات: ${firstLine(command, 50)}`,
      intent: "data_analysis",
      summary: `تحليل الملف ${target.path} ثم إعداد تقرير بالنتائج.`,
      steps,
      planner: "local",
    };
  }

  // A negation-only request must not fall through into an unrelated file read.
  if (
    hasNegatedWebIntent(normalized) ||
    hasNegatedMemorySave(normalized) ||
    hasNegatedMailRead(normalized)
  ) {
    return clarificationPlan(
      command,
      "احترمت القيد الذي ذكرته. لم أنفذ الإجراء المنفي ولم أستبدله بقراءة ملفات أو مهمة أخرى؛ حدّد المهمة التي تريد تنفيذها.",
    );
  }

  // General fallback: inspect, read the most relevant file, report.
  const target = pickFile(files, normalized, [".md", ".csv", ".json", ".txt"], [], true);
  if (!target) {
    return {
      title: `طلب عام: ${firstLine(command, 50)}`,
      intent: "general",
      summary: "طلب عام: عرض محتويات مساحة العمل مع اقتراحات لتحديد الهدف.",
      steps: [
        {
          title: "جرد مساحة العمل",
          description: "معرفة الملفات المتاحة قبل تحديد المهمة.",
          tool: "workspace.list",
          input: {},
        },
      ],
      planner: "local",
      note: CLARIFY_NOTE,
    };
  }
  steps.push({
    title: "جرد مساحة العمل",
    description: "معرفة الملفات المتاحة قبل أي قراءة.",
    tool: "workspace.list",
    input: {},
  });
  if (target) {
    const isData = target.ext === ".csv" || target.ext === ".json";
    steps.push({
      title: `${isData ? "تحليل" : "قراءة"} ${target.path}`,
      description: isData
        ? "تحليل بنية الملف واستخراج إحصاءات."
        : "قراءة الملف النصي ضمن النطاق المسموح.",
      tool: isData ? "data.analyze" : "file.read",
      input: { path: target.path },
    });
  }
  steps.push({
    title: "إنشاء التقرير",
    description: "تجميع ما تم في تقرير منظم.",
    tool: "report.create",
    input: { title },
  });
  if (wantsReport) {
    steps.push({
      title: "حفظ التقرير كملف",
      description: "حفظ التقرير في المجلد المسموح.",
      tool: "file.write",
      input: { path: outputPath(command) },
    });
  }
  return {
    title,
    intent: "general",
    summary: target
      ? `فحص مساحة العمل وتحليل ${target.path} ثم إنشاء تقرير.`
      : "فحص مساحة العمل ثم إنشاء تقرير بما هو متاح.",
    steps,
    planner: "local",
  };
}

/* ------------------------------------------------------------------ *
 * ORCHESTRATOR
 * ------------------------------------------------------------------ */

export async function planTask(
  command: string,
  options: { useLlm?: boolean; externalConsentToken?: string } = {},
): Promise<{ plan: Plan; note?: string }> {
  const policy = await getPolicy();

  if (options.useLlm) {
    const provider = resolveProvider(policy.cloud_model.provider);
    if (!provider) {
      const info = providerInfo(policy.cloud_model.provider);
      const note = `لا يوجد مزوّد نموذج مهيأ (${info.label}). تم استخدام المخطط المحلي.`;
      await logEvent("CLOUD_MODEL_UNAVAILABLE", {
        severity: "notice",
        detail: { requested: true },
      });
      return { plan: buildLocalPlan(command), note };
    }
    if (!policy.internet.enabled || !policy.cloud_model.enabled) {
      const note =
        "الاتصال الخارجي محظور: يجب تفعيل الإنترنت والنموذج الخارجي معاً. تم استخدام المخطط المحلي.";
      await logEvent("CLOUD_MODEL_BLOCKED_BY_POLICY", {
        actor: "security_gate",
        severity: "warning",
        detail: { provider: provider.name },
      });
      return { plan: buildLocalPlan(command), note };
    }
    try {
      const requestInfo = cloudModelRequestInfo(command.trim(), provider);
      // Persist an intent record with the exact payload fingerprint before network I/O.
      await logEventStrict("CLOUD_MODEL_REQUESTED", {
        actor: "owner",
        severity: "notice",
        detail: {
          provider: provider.name,
          model: provider.model,
          destinationHost: requestInfo.host,
          requestDigest: requestInfo.requestDigest,
          requestBytes: requestInfo.requestBytes,
          commandLength: command.length,
          includesOwnerCommand: requestInfo.includesOwnerCommand,
          includesSystemPlanningInstructions: requestInfo.includesSystemPlanningInstructions,
          includesToolCatalog: requestInfo.includesToolCatalog,
          includesWorkspaceFileNames: requestInfo.includesWorkspaceFileNames,
          includesFileContents: requestInfo.includesFileContents,
        },
      });
      if (!options.externalConsentToken) throw new Error("موافقة النموذج الخارجي غير موجودة.");
      const plan = await planWithProvider(provider, command, options.externalConsentToken, requestInfo.requestDigest);
      if (!plan) throw new Error("plan rejected by validator");
      await logEvent("CLOUD_MODEL_PLAN_ACCEPTED", {
        severity: "notice",
        detail: { provider: provider.name, model: provider.model, steps: plan.steps.length },
      });
      return {
        plan,
        note: `تم التخطيط بواسطة ${provider.label} (${provider.model}). النموذج خطّط فقط، والتنفيذ يبقى بيد بوابة الأمان.`,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      await logEvent("CLOUD_MODEL_FAILED", {
        severity: "warning",
        detail: { provider: provider.name, error: message.slice(0, 200) },
      });
      return {
        plan: buildLocalPlan(command),
        note: `فشل النموذج الخارجي (${message.slice(0, 80)}). تم الرجوع إلى المخطط المحلي.`,
      };
    }
  }

  return { plan: buildLocalPlan(command) };
}
