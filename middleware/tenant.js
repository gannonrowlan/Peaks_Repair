function getSessionUser(req) {
  return req.session?.user || null;
}

function attachTenant(req, res, next) {
  const currentUser = getSessionUser(req);

  res.locals.currentUser = currentUser;
  res.locals.orgId = currentUser?.organization_id ?? null;
  res.locals.currentUserRole = currentUser?.role ?? null;
  res.locals.isAuthenticated = Boolean(currentUser);

  return next();
}

module.exports = { attachTenant };