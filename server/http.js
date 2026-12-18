export const bad = (message, status = 400) => Object.assign(new Error(message), { status });

// Small in-memory limiter. Use a shared store if you run more than one server.
export function limit(max, windowMs, key = (req) => req.ip) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const id = key(req);
    const recent = (hits.get(id) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= max) return res.status(429).json({ error: 'Too many attempts. Wait a few minutes.' });
    hits.set(id, [...recent, now]);
    next();
  };
}
