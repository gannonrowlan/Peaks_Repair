const WINDOW_MS = Number(process.env.LOGIN_RATE_LIMIT_WINDOW_MS || 10 * 60 * 1000);
const MAX_ATTEMPTS_PER_IP = Number(process.env.LOGIN_RATE_LIMIT_MAX_IP || 30);
const MAX_ATTEMPTS_PER_ACCOUNT = Number(process.env.LOGIN_RATE_LIMIT_MAX_ACCOUNT || 10);

const attempts = new Map();

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function pruneExpired(now) {
  for (const [key, value] of attempts.entries()) {
    if (!value || value.expiresAt <= now) {
      attempts.delete(key);
    }
  }
}

function makeKey(kind, value) {
  return `${kind}:${String(value || "")}`;
}

function getClientIp(req) {
  return req.ip || req.connection?.remoteAddress || "unknown";
}

function getAttempt(key, now) {
  const entry = attempts.get(key);
  if (!entry || entry.expiresAt <= now) {
    attempts.delete(key);
    return null;
  }
  return entry;
}

function isBlocked(req) {
  const now = Date.now();
  pruneExpired(now);

  const email = normalizeEmail(req.body?.email);
  const ipKey = makeKey("ip", getClientIp(req));
  const accountKey = makeKey("acct", `${req.body?.orgId || ""}|${email}`);

  const ipAttempt = getAttempt(ipKey, now);
  if (ipAttempt && ipAttempt.count >= MAX_ATTEMPTS_PER_IP) {
    return true;
  }

  const accountAttempt = getAttempt(accountKey, now);
  if (accountAttempt && accountAttempt.count >= MAX_ATTEMPTS_PER_ACCOUNT) {
    return true;
  }

  return false;
}

function incrementKey(key, now) {
  const existing = getAttempt(key, now);
  if (!existing) {
    attempts.set(key, { count: 1, expiresAt: now + WINDOW_MS });
    return;
  }

  existing.count += 1;
  attempts.set(key, existing);
}

function recordFailure(req) {
  const now = Date.now();
  const email = normalizeEmail(req.body?.email);
  const ipKey = makeKey("ip", getClientIp(req));
  const accountKey = makeKey("acct", `${req.body?.orgId || ""}|${email}`);

  incrementKey(ipKey, now);
  incrementKey(accountKey, now);
}

function clearSuccess(req) {
  const email = normalizeEmail(req.body?.email);
  const ipKey = makeKey("ip", getClientIp(req));
  const accountKey = makeKey("acct", `${req.body?.orgId || ""}|${email}`);

  attempts.delete(ipKey);
  attempts.delete(accountKey);
}

module.exports = {
  isBlocked,
  recordFailure,
  clearSuccess,
};