import "server-only";
import { ApiError } from "./http";

/**
 * Fixed-window in-memory rate limiter. Adequate for a single app instance on a VPS.
 * For horizontal scaling, swap for a Redis-backed limiter with the same signature.
 */
const g = globalThis as unknown as { __rl?: Map<string, { count: number; reset: number }> };
const buckets = (g.__rl ??= new Map());

export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    if (buckets.size > 50_000) for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
    return;
  }
  b.count++;
  if (b.count > limit) throw new ApiError(429, `Too many requests. Try again in ${Math.ceil((b.reset - now) / 1000)}s.`, "rate_limited");
}
