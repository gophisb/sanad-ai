/**
 * B2-7 — sliding-window request limiter (in-memory, per server process).
 * Applied to task creation and task actions; login has its own lockout limiter.
 */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  consume(key: string, now = Date.now()): { ok: boolean; retryAfterMs: number; remaining: number } {
    const windowStart = now - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((time) => time > windowStart);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return { ok: false, retryAfterMs: Math.max(1, recent[0] + this.windowMs - now), remaining: 0 };
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 2_000) this.prune(now);
    return { ok: true, retryAfterMs: 0, remaining: this.limit - recent.length };
  }

  private prune(now: number): void {
    for (const [key, times] of this.hits) {
      if (!times.some((time) => time > now - this.windowMs)) this.hits.delete(key);
    }
  }
}

export const MAX_COMMAND_LENGTH = 2_000;

const globalForLimits = globalThis as typeof globalThis & {
  __commanderCommandLimiter?: RateLimiter;
  __commanderActionLimiter?: RateLimiter;
};

/** 20 new tasks and 120 task actions per minute per client. */
export const commandLimiter = globalForLimits.__commanderCommandLimiter ?? new RateLimiter(20, 60_000);
export const actionLimiter = globalForLimits.__commanderActionLimiter ?? new RateLimiter(120, 60_000);
globalForLimits.__commanderCommandLimiter = commandLimiter;
globalForLimits.__commanderActionLimiter = actionLimiter;

export function tooManyRequests(retryAfterMs: number): Response {
  const seconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
  return Response.json(
    { ok: false, error: `طلبات كثيرة. أعد المحاولة بعد ${seconds} ثانية.`, code: "RATE_LIMITED" },
    { status: 429, headers: { "Retry-After": String(seconds) } },
  );
}
