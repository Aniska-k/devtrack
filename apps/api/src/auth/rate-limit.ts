import type { NextFunction, Request, Response } from "express";

type RateLimitOptions = {
  windowMs: number;
  maxRequests: number;
  message: string;
  enabled?: boolean;
};

type RateLimitBucket = { count: number; resetAt: number };

export function createRateLimit(options: RateLimitOptions) {
  const buckets = new Map<string, RateLimitBucket>();
  let nextPruneAt = 0;

  return (request: Request, response: Response, next: NextFunction) => {
    if (options.enabled === false) return next();

    const now = Date.now();
    if (now >= nextPruneAt) {
      for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(key);
      }
      nextPruneAt = now + Math.min(options.windowMs, 60_000);
    }

    const key = request.ip || request.socket.remoteAddress || "unknown";
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    }

    const remaining = Math.max(0, options.maxRequests - bucket.count - 1);
    response.setHeader("RateLimit-Limit", String(options.maxRequests));
    response.setHeader("RateLimit-Remaining", String(remaining));
    response.setHeader("RateLimit-Reset", String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count >= options.maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      response.setHeader("Retry-After", String(retryAfterSeconds));
      response.status(429).json({ error: options.message, retryAfterSeconds });
      return;
    }

    bucket.count += 1;
    next();
  };
}
