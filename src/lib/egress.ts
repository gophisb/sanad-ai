import { logEvent, logEventStrict } from "@/lib/audit";
import { getPolicy } from "@/lib/policy";
import { consumeExternalConsent, digestConsentContext } from "@/lib/external-consent";

export type ExternalPurpose = "cloud_model" | "web_search";

const PROVIDER_HOSTS: Record<ExternalPurpose, Record<string, string>> = {
  cloud_model: {
    openai: "api.openai.com",
    openrouter: "openrouter.ai",
    groq: "api.groq.com",
    anthropic: "api.anthropic.com",
    gemini: "generativelanguage.googleapis.com",
  },
  web_search: {
    tavily: "api.tavily.com",
    brave: "api.search.brave.com",
    serper: "google.serper.dev",
  },
};

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_REQUEST_BYTES = 256 * 1024;

export function externalRequestDigest(
  input: string | URL,
  init: RequestInit,
  scope: { purpose: ExternalPurpose; provider: string; model?: string },
): string {
  const url = input instanceof URL ? input.toString() : new URL(input).toString();
  const headers = new Headers(init.headers);
  const headerNames = [...headers.keys()].map((name) => name.toLowerCase()).sort();
  const body = typeof init.body === "string" ? init.body : "";
  return digestConsentContext(JSON.stringify({
    purpose: scope.purpose,
    provider: scope.provider,
    model: scope.model ?? null,
    url,
    method: (init.method ?? "GET").toUpperCase(),
    headerNames,
    body,
  }));
}

function assertDestination(url: URL, purpose: ExternalPurpose, provider: string): void {
  if (url.protocol !== "https:") throw new Error("الاتصال الخارجي يتطلب HTTPS.");
  if (url.username || url.password) throw new Error("بيانات اعتماد داخل عنوان الوجهة مرفوضة.");
  if (url.port && url.port !== "443") throw new Error("منافذ الاتصال المخصصة غير مسموحة.");
  const expectedHost = PROVIDER_HOSTS[purpose][provider];
  if (!expectedHost || url.hostname.toLowerCase() !== expectedHost) {
    throw new Error("مضيف الوجهة لا يطابق المزوّد المحدد؛ أُوقف الإرسال قبل استهلاك الموافقة.");
  }
}

async function readBounded(response: Response): Promise<Response> {
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new Error("استجابة المزود تتجاوز الحد المسموح.");
  }
  if (!response.body || [204, 205, 304].includes(response.status)) return response;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw new Error("استجابة المزود تتجاوز الحد المسموح.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Response(bytes, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

/**
 * The only application-level outbound HTTP gateway.
 * The gateway reloads policy at request time and requires explicit one-shot owner approval.
 */
export async function externalFetch(
  input: string | URL,
  init: RequestInit,
  options: {
    purpose: ExternalPurpose;
    provider: string;
    model?: string;
    consentToken: string;
    requestDigest: string;
    timeoutMs?: number;
  },
): Promise<Response> {
  const policy = await getPolicy();
  if (policy.internet.enabled !== true) throw new Error("الاتصال الخارجي محظور: الإنترنت معطّل في السياسة.");
  const section = options.purpose === "cloud_model" ? policy.cloud_model : policy.internet;
  if (section.enabled !== true) throw new Error("الاتصال الخارجي محظور في السياسة الأمنية.");

  const url = input instanceof URL ? input : new URL(input);
  assertDestination(url, options.purpose, options.provider);

  if (init.body !== undefined && init.body !== null && typeof init.body !== "string") {
    throw new Error("نوع جسم الطلب غير مدعوم في بوابة الاتصال الخارجي.");
  }
  const body = typeof init.body === "string" ? init.body : "";
  const requestBytes = new TextEncoder().encode(body).byteLength;
  if (requestBytes > MAX_REQUEST_BYTES) {
    throw new Error("الطلب المرسل إلى المزود يتجاوز الحد المسموح.");
  }
  const actualDigest = externalRequestDigest(url, init, {
    purpose: options.purpose,
    provider: options.provider,
    model: options.model,
  });
  if (actualDigest !== options.requestDigest) {
    throw new Error("بصمة الطلب الفعلي لا تطابق الموافقة؛ أُوقف الاتصال قبل إرسال البيانات.");
  }

  await consumeExternalConsent(options.consentToken, {
    purpose: options.purpose,
    provider: options.provider,
    model: options.model,
    host: url.host,
    requestDigest: options.requestDigest,
  });

  const detail = {
    purpose: options.purpose,
    provider: options.provider,
    model: options.model ?? null,
    destination: url.origin,
    method: init.method ?? "GET",
    requestBytes: new TextEncoder().encode(body).byteLength,
    includesApiKeyInHeader: true,
    apiKeyLogged: false,
  };
  await logEventStrict("EXTERNAL_CONNECTION_STARTED", {
    actor: "owner",
    severity: "notice",
    detail,
  });

  try {
    const timeoutSignal = AbortSignal.timeout(options.timeoutMs ?? 20_000);
    const signal = init.signal ? AbortSignal.any([init.signal, timeoutSignal]) : timeoutSignal;
    const response = await fetch(url, {
      ...init,
      redirect: "error",
      signal,
    });
    const bounded = await readBounded(response);
    await logEvent("EXTERNAL_CONNECTION_COMPLETED", {
      actor: "egress_gateway",
      severity: response.ok ? "info" : "warning",
      detail: { ...detail, status: response.status, ok: response.ok },
    });
    return bounded;
  } catch (error) {
    await logEvent("EXTERNAL_CONNECTION_FAILED", {
      actor: "egress_gateway",
      severity: "warning",
      detail: {
        purpose: options.purpose,
        provider: options.provider,
        destination: url.origin,
        error: error instanceof Error ? error.message.slice(0, 160) : "network error",
      },
    });
    throw error;
  }
}
