const { AppError } = require("../utils/errors");

function sendJson(res, status, data, meta = undefined) {
  const payload = { ok: status < 400, data };
  if (meta !== undefined) payload.meta = meta;
  return res.status(status).json(payload);
}

function asyncApi(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res, next);
    } catch (error) {
      if (error instanceof AppError) {
        return sendJson(res, error.status, null, {
          error: error.message,
          code: error.code,
        });
      }

      return next(error);
    }
  };
}

function parseApiLimit(value, fallback = 50, max = 200) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, max);
}

module.exports = {
  sendJson,
  asyncApi,
  parseApiLimit,
};
