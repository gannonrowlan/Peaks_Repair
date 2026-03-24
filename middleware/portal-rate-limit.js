const WINDOW_MS = Number(process.env.PORTAL_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000);
const MAX_ATTEMPTS_PER_IP = Number(process.env.PORTAL_RATE_LIMIT_MAX_IP || 20);

const attempts = new Map();

function getClientIp(req) {
  return req.ip || req.connection?.remoteAddress || "unknown";
}

function pruneExpired(now) {
  for (const [key, value] of attempts.entries()) {
    if (!value || value.expiresAt <= now) {
      attempts.delete(key);
    }
  }
}

function isBlocked(req) {
  const now = Date.now();
  pruneExpired(now);

  const entry = attempts.get(getClientIp(req));
  if (!entry || entry.expiresAt <= now) return false;

  return entry.count >= MAX_ATTEMPTS_PER_IP;
}

function recordAttempt(req) {
  const now = Date.now();
  const key = getClientIp(req);
  const existing = attempts.get(key);

  if (!existing || existing.expiresAt <= now) {
    attempts.set(key, { count: 1, expiresAt: now + WINDOW_MS });
    return;
  }

  existing.count += 1;
  attempts.set(key, existing);
}

module.exports = {
  isBlocked,
  recordAttempt,
};
