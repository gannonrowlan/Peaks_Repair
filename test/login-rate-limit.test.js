const test = require("node:test");
const assert = require("node:assert/strict");

process.env.LOGIN_RATE_LIMIT_WINDOW_MS = "60000";
process.env.LOGIN_RATE_LIMIT_MAX_IP = "3";
process.env.LOGIN_RATE_LIMIT_MAX_ACCOUNT = "2";

const loginRateLimit = require("../middleware/login-rate-limit");

function makeReq({ ip, orgId, email }) {
  return {
    ip,
    body: {
      orgId,
      email,
    },
  };
}

test("blocks after too many attempts for account", () => {
  const req = makeReq({ ip: "10.0.0.1", orgId: "1", email: "person@example.com" });

  assert.equal(loginRateLimit.isBlocked(req), false);
  loginRateLimit.recordFailure(req);
  assert.equal(loginRateLimit.isBlocked(req), false);
  loginRateLimit.recordFailure(req);
  assert.equal(loginRateLimit.isBlocked(req), true);
});

test("clearSuccess unblocks counters", () => {
  const req = makeReq({ ip: "10.0.0.2", orgId: "1", email: "other@example.com" });

  loginRateLimit.recordFailure(req);
  loginRateLimit.recordFailure(req);
  assert.equal(loginRateLimit.isBlocked(req), true);

  loginRateLimit.clearSuccess(req);
  assert.equal(loginRateLimit.isBlocked(req), false);
});