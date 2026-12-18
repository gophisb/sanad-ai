import { asRecord, asString, type Plan, type PlannedStep } from "@/lib/types";
import { normalizeArabic } from "@/lib/arabic";
import { TOOLS, catalogForPrompt } from "@/lib/tools";
import { listWorkspaceFiles } from "@/lib/paths";
import { externalFetch, externalRequestDigest } from "@/lib/egress";
import { validateToolInput } from "@/lib/tool-input-contracts";


export type ProviderName = "openai" | "openrouter" | "groq" | "anthropic" | "gemini" | "none";

export type ProviderInfo = {
  name: ProviderName;
  label: string;
  model: string;
  configured: boolean;
  destinationHost?: string | null;
  destinationPath?: string | null;
  requestMethod?: string;
  authHeaderName?: string | null;
};

type ProviderRuntime = ProviderInfo & { key: string; baseUrl: string };

function candidates(): ProviderRuntime[] {
  const base: ProviderRuntime[] = [
    {
      name: "openai",
      label: "OpenAI",
      key: process.env.OPENAI_API_KEY ?? "",
      model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
      baseUrl: (process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/$/, ""),
      configured: false,
    },
    {
      name: "openrouter",
      label: "OpenRouter",
      key: process.env.OPENROUTER_API_KEY ?? "",
      model: process.env.OPENROUTER_MODEL ?? "openai/gpt-4o-mini",
      baseUrl: (process.env.OPENROUTER_BASE_URL ?? "https://openrouter.ai/api/v1").replace(/\/$/, ""),
      configured: false,
    },
    {
      name: "groq",
      label: "Groq",
      key: process.env.GROQ_API_KEY ?? "",
      model: process.env.GROQ_MODEL ?? "llama-3.3-70b-versatile",
      baseUrl: (process.env.GROQ_BASE_URL ?? "https://api.groq.com/openai/v1").replace(/\/$/, ""),
      configured: false,
    },
    {
      name: "anthropic",
      label: "Anthropic",
      key: process.env.ANTHROPIC_API_KEY ?? "",
      model: process.env.ANTHROPIC_MODEL ?? "claude-3-5-sonnet-latest",
      baseUrl: "https://api.anthropic.com/v1",
      configured: false,
    },
    {
      name: "gemini",
      label: "Google Gemini",
      key: process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY ?? "",
      model: process.env.GEMINI_MODEL ?? "gemini-2.0-flash",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      configured: false,
    },
  ];
  return base.map((provider) => ({ ...provider, configured: provider.key.trim().length > 0 }));
}

function providerAuthHeader(name: ProviderName): string | null {
  if (name === "anthropic") return "x-api-key";
  if (name === "gemini") return "x-goog-api-key";
  if (name === "openai" || name === "openrouter" || name === "groq") return "authorization";
  return null;
}

/** Resolve the active provider without ever exposing the key. */
export function resolveProvider(preferred = "auto"): ProviderRuntime | null {
  const list = candidates();
  if (preferred && preferred !== "auto") {
    const exact = list.find((provider) => provider.name === preferred && provider.configured);
    if (exact) return exact;
  }
  return list.find((provider) => provider.configured) ?? null;
}

export function providerInfo(preferred = "auto"): ProviderInfo {
  const list = candidates();
  const active = resolveProvider(preferred);
  if (active) {
    let destinationHost: string | null = null;
    let destinationPath: string | null = null;
    try {
      const suffix = active.name === "anthropic"
        ? "/messages"
        : active.name === "gemini"
          ? `/models/${active.model}:generateContent`
          : "/chat/completions";
      const endpoint = new URL(`${active.baseUrl}${suffix}`);
      destinationHost = endpoint.host;
      destinationPath = endpoint.pathname;
    } catch {
      destinationHost = "invalid URL";
      destinationPath = null;
    }
    return {
      name: active.name,
      label: active.label,
      model: active.model,
      configured: true,
      destinationHost,
      destinationPath,
      requestMethod: "POST",
      authHeaderName: providerAuthHeader(active.name),
    };
  }
  return {
    name: "none",
    label: "غير مهيأ",
    model: list[0].model,
    configured: false,
    destinationHost: null,
  };
}

const SYSTEM_PROMPT = `أنت «محرك التخطيط» في COMMANDER AI. مهمتك الوحيدة هي تحويل طلب المستخدم العربي إلى خطة عمل منظمة.
قواعد ملزمة:
1. لا تنفّذ شيئاً. أنت تخطط فقط.
2. استخدم الأدوات المذكورة في الكتالوج فقط، ولا تخترع أسماء أدوات.
3. كل الخطوات يجب أن تكون قابلة للتحقق، ولا تزد عن 8 خطوات.
4. المسارات نسبية إلى جذر المشروع (مثل workspace/emails.json).
5. لا تفترض صلاحيات: بوابة الأمان هي التي تقرر الموافقة أو الرفض.
6. أعد JSON صالحاً فقط بهذا الشكل:
{"title":"عنوان قصير","intent":"mail|data_analysis|data_compare|file_search|task_list|report|web_search|memory_save|memory_recall|project_audit|general","summary":"جملة تلخّص الخطة","steps":[{"title":"...","description":"...","tool":"اسم الأداة","input":{}}]}`;

function userPrompt(command: string): string {
  const files = listWorkspaceFiles()
    .map((file) => file.path)
    .join(", ");
  return [
    `طلب المالك: ${command}`,
    "",
    "كتالوج الأدوات:",
    catalogForPrompt(),
    "",
    `ملفات مساحة العمل المتاحة: ${files || "لا شيء"}`,
  ].join("\n");
}

type PreparedProviderRequest = {
  url: string;
  init: RequestInit;
  requestDigest: string;
};

function prepareProviderRequest(
  provider: ProviderRuntime,
  system: string,
  user: string,
): PreparedProviderRequest {
  let url: string;
  let init: RequestInit;
  if (provider.name === "anthropic") {
    url = `${provider.baseUrl}/messages`;
    init = {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": provider.key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: provider.model,
        max_tokens: 1600,
        system,
        messages: [{ role: "user", content: user }],
      }),
    };
  } else if (provider.name === "gemini") {
    url = `${provider.baseUrl}/models/${provider.model}:generateContent`;
    init = {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": provider.key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
      }),
    };
  } else {
    url = `${provider.baseUrl}/chat/completions`;
    init = {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${provider.key}`,
      },
      body: JSON.stringify({
        model: provider.model,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    };
  }
  return {
    url,
    init,
    requestDigest: externalRequestDigest(url, init, {
      purpose: "cloud_model",
      provider: provider.name,
      model: provider.model,
    }),
  };
}

/** Public, non-secret consent details for the exact payload that will be sent. */
export function cloudModelRequestInfo(command: string, provider: ProviderRuntime) {
  const prepared = prepareProviderRequest(provider, SYSTEM_PROMPT, userPrompt(command));
  const host = new URL(prepared.url).host;
  const body = typeof prepared.init.body === "string" ? prepared.init.body : "";
  return {
    provider: provider.name,
    model: provider.model,
    host,
    requestDigest: prepared.requestDigest,
    requestBytes: new TextEncoder().encode(body).byteLength,
    includesOwnerCommand: true,
    includesSystemPlanningInstructions: true,
    includesToolCatalog: true,
    includesWorkspaceFileNames: true,
    includesFileContents: false,
    method: prepared.init.method ?? "GET",
    path: new URL(prepared.url).pathname,
    authHeaderName: providerAuthHeader(provider.name),
  };
}

async function callProvider(
  provider: ProviderRuntime,
  prepared: PreparedProviderRequest,
  consentToken: string,
): Promise<string> {
  const response = await externalFetch(prepared.url, prepared.init, {
    purpose: "cloud_model",
    provider: provider.name,
    model: provider.model,
    consentToken,
    requestDigest: prepared.requestDigest,
    timeoutMs: 30_000,
  });
  if (!response.ok) throw new Error(`${provider.label} HTTP ${response.status}`);
  const data = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
    content?: { text?: string }[];
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  if (provider.name === "anthropic") {
    return (data.content ?? []).map((part) => part.text ?? "").join("\\n");
  }
  if (provider.name === "gemini") {
    return (data.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? "").join("\\n");
  }
  return data.choices?.[0]?.message?.content ?? "";
}

function extractJson(text: string): unknown {
  const fenced = text.replace(/```(?:json)?/gi, "```").split("```");
  const raw = fenced.length >= 3 ? fenced[1] : text;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) throw new Error("no json object in response");
  return JSON.parse(raw.slice(start, end + 1));
}

const VALID_INTENTS = new Set([
  "mail", "data_analysis", "data_compare", "file_search", "task_list",
  "report", "web_search", "memory_save", "memory_recall", "project_audit", "general",
]);

/** Core action tools must agree with the model's declared intent. */
const TOOL_INTENTS: Record<string, string> = {
  "mail.read": "mail",
  "data.analyze": "data_analysis",
  "data.compare": "data_compare",
  "file.search": "file_search",
  "task.list": "task_list",
  "web.search": "web_search",
  "memory.save": "memory_save",
  "memory.recall": "memory_recall",
  "project.audit": "project_audit",
};

function violatesIntentToolConsistency(intent: string, tools: string[]): boolean {
  if (tools.some((tool) => TOOL_INTENTS[tool] && TOOL_INTENTS[tool] !== intent)) return true;

  const requiredTools: Record<string, string[]> = {
    mail: ["mail.read"],
    data_analysis: ["data.analyze", "workspace.list"],
    data_compare: ["data.compare"],
    file_search: ["file.search"],
    task_list: ["task.list"],
    report: ["report.create"],
    web_search: ["web.search"],
    memory_save: ["memory.save"],
    memory_recall: ["memory.recall"],
    project_audit: ["project.audit"],
    general: [],
  };
  const required = requiredTools[intent] ?? [];
  return required.length > 0 && !required.some((tool) => tools.includes(tool));
}

/** Explicit owner constraints override model suggestions; ambiguity fails closed. */
function violatesExplicitCommandConstraints(command: string, tools: string[]): boolean {
  const text = normalizeArabic(command);
  const has = (pattern: RegExp) => pattern.test(text);
  const hasTool = (name: string) => tools.includes(name);

  const forbidsInternet =
    has(/(?:^|\s)(?:لا|لم|لن)\s+(?:تستخدم|استخدم|تتصل|اتصل|تبحث|ابحث)(?:\s+في)?\s+(?:ال)?انترنت/u) ||
    has(/^(?:بدون|دون)\s+(?:(?:اتصال|استخدام)\s+)?(?:بال)?(?:ال)?انترنت(?:\s|$)/u);
  if (forbidsInternet && hasTool("web.search")) return true;

  const forbidsMemorySave =
    has(/(?:^|\s)(?:لا|لم|لن)\s+(?:تحفظ|احفظ|تسجل|سجل|تخزن|خزن)(?:\s|$)/u);
  if (forbidsMemorySave && hasTool("memory.save")) return true;

  const forbidsMailRead =
    has(/(?:^|\s)(?:لا|لم|لن)\s+(?:تقرا|اقرا|تفتح|افتح)(?:\s|$).*(?:بريد|رسائل|ايميل|صندوق)/u);
  if (forbidsMailRead && hasTool("mail.read")) return true;

  const requestsMailSend =
    has(/(?:^|\s)(?:ارسل|ترسل|ارسال|ابعث|بعث)(?:\s|$)/u) &&
    has(/(?:بريد|رسائل|رساله|ايميل|ايميلات|صندوق|mail|inbox|email)/u);
  if (requestsMailSend && hasTool("mail.read")) return true;

  return false;
}

/** Validate and normalise a model-produced plan. Tools/risk come from our registry only. */
export function validatePlan(raw: unknown, plannerLabel: string, fallbackTitle: string, command = ""): Plan | null {
  const root = asRecord(raw);
  if (!Array.isArray(root.steps) || root.steps.length === 0 || root.steps.length > 8) return null;
  const steps: PlannedStep[] = [];

  for (const item of root.steps) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return null;
    const step = asRecord(item);
    const toolName = asString(step.tool);
    const spec = TOOLS[toolName];
    if (!spec) return null;
    const validated = validateToolInput(toolName, step.input);
    if (!validated.ok) return null;
    const title = asString(step.title).trim() || spec.title;
    steps.push({
      title: title.slice(0, 120),
      description: asString(step.description).trim().slice(0, 400) || spec.description,
      tool: spec.name,
      input: validated.input,
      risk: spec.risk,
    });
  }

  const intent = asString(root.intent, "general").slice(0, 40) || "general";
  if (!VALID_INTENTS.has(intent)) return null;
  const plannedTools = steps.map((step) => step.tool);
  if (violatesIntentToolConsistency(intent, plannedTools)) return null;
  if (command && violatesExplicitCommandConstraints(command, plannedTools)) return null;

  return {
    title: (asString(root.title).trim() || fallbackTitle).slice(0, 140),
    intent,
    summary: asString(root.summary).trim().slice(0, 500) || "خطة مقترحة من النموذج اللغوي.",
    steps,
    planner: plannerLabel,
  };
}

export async function planWithProvider(
  provider: ProviderRuntime,
  command: string,
  consentToken: string,
  requestDigest: string,
): Promise<Plan | null> {
  const prepared = prepareProviderRequest(provider, SYSTEM_PROMPT, userPrompt(command));
  if (prepared.requestDigest !== requestDigest) {
    throw new Error("تغيّرت بيانات التخطيط أو ملفات مساحة العمل منذ عرض الموافقة؛ أُوقف الإرسال.");
  }
  const text = await callProvider(provider, prepared, consentToken);
  const parsed = extractJson(text);
  return validatePlan(parsed, provider.name, command.slice(0, 60), command);
}
