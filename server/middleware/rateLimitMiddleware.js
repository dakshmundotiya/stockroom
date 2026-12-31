/**
 * Lightweight, zero-dependency in-memory rate limiter for authentication endpoints.
 *
 * LIMITATIONS & TRADE-OFFS (documented):
 * 1. Single-instance memory store: counters reset on server restart/redeploy and are NOT
 *    shared across horizontally scaled instances/replicas. Use Redis or edge rate limiting
 *    if Stockroom ever scales across multiple instances.
 * 2. Per-request reservation release: each incoming request reserves 1 slot on entry and
 *    a successful (2xx) response releases ONLY its own reservation (verified against the
 *    exact bucket reference so old requests never mutate a replacement window).
 *    - Trade-off: a valid login after earlier failures does NOT erase those prior failures
 *      within the active window. This prevents concurrent/shared-NAT successful logins from
 *      resetting an attacker's failure counter, while still allowing the owner to log in as
 *      long as prior failures remain below `max`.
 *    - Trade-off: aborted requests that never emit `finish` keep their slot until window
 *      expiry (fail-closed behavior).
 *
 * IP resolution relies strictly on Express's `req.ip` (governed by `app.set('trust proxy', ...)`
 * configured via TRUST_PROXY). Raw `X-Forwarded-For` headers are never parsed directly.
 */

const DEFAULT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_MAX_ATTEMPTS = 10;
const DEFAULT_MAX_ENTRIES = 5000;

const parsePositiveInt = (raw, fallback) => {
  const num = Number.parseInt(raw, 10);
  return Number.isInteger(num) && num >= 1 ? num : fallback;
};

const createLoginRateLimiter = ({
  windowMs = parsePositiveInt(process.env.LOGIN_RATE_LIMIT_WINDOW_MS, DEFAULT_WINDOW_MS),
  max = parsePositiveInt(process.env.LOGIN_RATE_LIMIT_MAX, DEFAULT_MAX_ATTEMPTS),
  skipSuccessfulRequests = true,
  maxEntries = DEFAULT_MAX_ENTRIES,
  nowFn = Date.now,
} = {}) => {
  const store = new Map();

  const pruneExpired = (now) => {
    for (const [key, entry] of store.entries()) {
      if (entry.resetAt <= now) {
        store.delete(key);
      }
    }
  };

  const enforceCapacity = () => {
    while (store.size >= maxEntries) {
      const oldestKey = store.keys().next().value;
      if (oldestKey === undefined) break;
      store.delete(oldestKey);
    }
  };

  const middleware = (req, res, next) => {
    const now = nowFn();
    const key = req.ip || req.socket?.remoteAddress || 'unknown';

    // Opportunistically prune expired entries if map grows large
    if (store.size >= maxEntries) {
      pruneExpired(now);
    }

    let bucket = store.get(key);
    if (!bucket || bucket.resetAt <= now) {
      if (!bucket && store.size >= maxEntries) {
        enforceCapacity();
      }
      bucket = { count: 0, resetAt: now + windowMs };
      store.set(key, bucket);
    }

    if (bucket.count >= max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.set('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        success: false,
        error: 'TooManyRequests',
        message: 'Too many login attempts. Please wait a few minutes and try again.',
      });
    }

    // Reserve one slot on entry to prevent concurrent burst bypass
    bucket.count += 1;

    if (skipSuccessfulRequests) {
      let released = false;
      res.once('finish', () => {
        if (released || res.statusCode < 200 || res.statusCode >= 300) return;
        released = true;

        // Guard against old requests mutating or deleting an expired/replaced window
        if (store.get(key) !== bucket) return;

        bucket.count = Math.max(0, bucket.count - 1);
        if (bucket.count === 0) {
          store.delete(key);
        }
      });
    }

    return next();
  };

  middleware.reset = () => {
    store.clear();
  };

  middleware.getStoreSize = () => store.size;

  return middleware;
};

const loginRateLimiter = createLoginRateLimiter();

// Dedicated rate limiter for passwordless public demo login: counts every request (including 2xx)
const demoLoginRateLimiter = createLoginRateLimiter({
  windowMs: parsePositiveInt(process.env.DEMO_RATE_LIMIT_WINDOW_MS, DEFAULT_WINDOW_MS),
  max: parsePositiveInt(process.env.DEMO_RATE_LIMIT_MAX, 20),
  skipSuccessfulRequests: false,
});

module.exports = {
  DEFAULT_WINDOW_MS,
  DEFAULT_MAX_ATTEMPTS,
  createLoginRateLimiter,
  loginRateLimiter,
  demoLoginRateLimiter,
};
