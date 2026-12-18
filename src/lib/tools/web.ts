import { asNumber, asString, type ToolSpec } from "@/lib/types";
import { externalFetch, externalRequestDigest } from "@/lib/egress";

type SearchHit = { title: string; url: string; snippet: string };

type ProviderConfig = { name: string; label: string; key: string };

async function searchFetch(
  input: string | URL,
  init: RequestInit,
  provider: string,
  consentToken: string,
): Promise<Response> {
  const scope = { purpose: "web_search" as const, provider };
  return externalFetch(input, init, {
    ...scope,
    consentToken,
    requestDigest: externalRequestDigest(input, init, scope),
    timeoutMs: 20_000,
  });
}

/** Optional search providers. The tool never runs without an owner approval. */
function configuredProvider(): ProviderConfig | null {
  const candidates: ProviderConfig[] = [
    { name: "tavily", label: "Tavily", key: process.env.TAVILY_API_KEY ?? "" },
    { name: "brave", label: "Brave Search", key: process.env.BRAVE_SEARCH_API_KEY ?? "" },
    { name: "serper", label: "Serper", key: process.env.SERPER_API_KEY ?? "" },
  ];
  return candidates.find((candidate) => candidate.key.trim().length > 0) ?? null;
}

export function installedSearchProvider(): string | null {
  return configuredProvider()?.label ?? null;
}

export function installedSearchDestination(): { label: string; host: string } | null {
  const provider = configuredProvider();
  if (!provider) return null;
  const hosts: Record<string, string> = {
    tavily: "api.tavily.com",
    brave: "api.search.brave.com",
    serper: "google.serper.dev",
  };
  return { label: provider.label, host: hosts[provider.name] };
}

export function searchRequestDigest(query: string, requestedLimit: number): string | null {
  const provider = configuredProvider();
  if (!provider) return null;
  const limit = Math.min(Math.max(requestedLimit, 1), 10);
  if (provider.name === "tavily") {
    const url = "https://api.tavily.com/search";
    const init: RequestInit = {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${provider.key}` },
      body: JSON.stringify({ query, max_results: limit, search_depth: "basic" }),
    };
    return externalRequestDigest(url, init, { purpose: "web_search", provider: provider.name });
  }
  if (provider.name === "brave") {
    const url = new URL("https://api.search.brave.com/res/v1/web/search");
    url.searchParams.set("q", query);
    url.searchParams.set("count", String(limit));
    const init: RequestInit = {
      headers: { accept: "application/json", "x-subscription-token": provider.key },
    };
    return externalRequestDigest(url, init, { purpose: "web_search", provider: provider.name });
  }
  const url = "https://google.serper.dev/search";
  const init: RequestInit = {
    method: "POST",
    headers: { "content-type": "application/json", "X-API-KEY": provider.key },
    body: JSON.stringify({ q: query, num: limit }),
  };
  return externalRequestDigest(url, init, { purpose: "web_search", provider: provider.name });
}

export function installedSearchConsentInfo(): { name: string; label: string; host: string } | null {
  const provider = configuredProvider();
  if (!provider) return null;
  const destination = installedSearchDestination();
  if (!destination) return null;
  return { name: provider.name, label: destination.label, host: destination.host };
}

async function runSearch(provider: ProviderConfig, query: string, limit: number, consentToken: string): Promise<SearchHit[]> {
  const signal = AbortSignal.timeout(20_000);

  if (provider.name === "tavily") {
    const response = await searchFetch("https://api.tavily.com/search", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${provider.key}`,
      },
      body: JSON.stringify({ query, max_results: limit, search_depth: "basic" }),
      signal,
    }, provider.name, consentToken);
    if (!response.ok) throw new Error(`Tavily HTTP ${response.status}`);
    const data = (await response.json()) as { results?: { title?: string; url?: string; content?: string }[] };
    return (data.results ?? []).map((item) => ({
      title: item.title ?? "",
      url: item.url ?? "",
      snippet: (item.content ?? "").slice(0, 280),
    }));
  }

  if (provider.name === "brave") {
    const url = new URL("https://api.search.brave.com/res/v1/web/search");
    url.searchParams.set("q", query);
    url.searchParams.set("count", String(limit));
    const response = await searchFetch(url, {
      headers: { accept: "application/json", "x-subscription-token": provider.key },
      signal,
    }, provider.name, consentToken);
    if (!response.ok) throw new Error(`Brave HTTP ${response.status}`);
    const data = (await response.json()) as {
      web?: { results?: { title?: string; url?: string; description?: string }[] };
    };
    return (data.web?.results ?? []).map((item) => ({
      title: item.title ?? "",
      url: item.url ?? "",
      snippet: (item.description ?? "").replace(/<[^>]+>/g, "").slice(0, 280),
    }));
  }

  const response = await searchFetch("https://google.serper.dev/search", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-API-KEY": provider.key,
    },
    body: JSON.stringify({ q: query, num: limit }),
    signal,
  }, provider.name, consentToken);
  if (!response.ok) throw new Error(`Serper HTTP ${response.status}`);
  const data = (await response.json()) as {
    organic?: { title?: string; link?: string; snippet?: string }[];
  };
  return (data.organic ?? []).map((item) => ({
    title: item.title ?? "",
    url: item.link ?? "",
    snippet: (item.snippet ?? "").slice(0, 280),
  }));
}

export const webSearch: ToolSpec = {
  name: "web.search",
  title: "بحث في الإنترنت",
  description:
    "بحث خارجي يتطلب موافقة صريحة من المالك. لا يعمل إلا إذا كان قسم الإنترنت مفعّلاً في السياسة ومزوّد البحث مهيأً.",
  risk: "external",
  section: "internet",
  inputs: ["query", "limit"],
  retrySafety: "safe_retry",
  async run(input, ctx) {
    const query = asString(input.query).trim();
    if (query.length === 0) {
      return { ok: false, summary: "عبارة البحث فارغة.", error: "empty query" };
    }
    if (!ctx.policy.internet.enabled) {
      return {
        ok: false,
        summary: "الإنترنت معطّل في السياسة الأمنية.",
        error: "internet disabled by policy",
      };
    }
    const provider = configuredProvider();
    if (!provider) {
      return {
        ok: false,
        summary:
          "لا يوجد مزوّد بحث مهيأ. أضف TAVILY_API_KEY أو BRAVE_SEARCH_API_KEY أو SERPER_API_KEY إلى متغيرات البيئة.",
        error: "no search provider configured",
      };
    }
    const limit = Math.min(Math.max(asNumber(input.limit, 5), 1), 10);
    try {
      if (!ctx.externalConsentToken) throw new Error("موافقة البحث الخارجية غير موجودة.");
      const hits = await runSearch(provider, query, limit, ctx.externalConsentToken);
      if (hits.length === 0) {
        return { ok: true, summary: `لم تُوجد نتائج لـ «${query}».`, data: { query, hits: [], markdown: "لا نتائج." } };
      }
      const markdown = [
        `**نتائج البحث عبر ${provider.label}:** «${query}»`,
        "",
        ...hits.map(
          (hit, index) => `${index + 1}. [${hit.title || hit.url}](${hit.url})\n   ${hit.snippet}`,
        ),
      ].join("\n");
      return {
        ok: true,
        summary: `تم إرجاع ${hits.length} نتيجة بحث لـ «${query}» عبر ${provider.label}.`,
        data: { query, provider: provider.label, hits, markdown },
      };
    } catch (error) {
      return {
        ok: false,
        summary: "فشل البحث الخارجي.",
        error: error instanceof Error ? error.message : "search failed",
      };
    }
  },
};
