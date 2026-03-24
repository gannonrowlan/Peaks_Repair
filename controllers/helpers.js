const { AppError } = require("../utils/errors");

function orgId(req) {
  return req.session.user.organization_id;
}

function currentUserId(req) {
  return req.session.user.id;
}

function clientIp(req) {
  return req.ip || req.connection?.remoteAddress || null;
}

function isAppError(error) {
  return error instanceof AppError;
}

module.exports = {
  orgId,
  currentUserId,
  clientIp,
  isAppError,
};
