const bcrypt = require("bcrypt");
const pool = require("../db/pool");
const { safeReturnTo } = require("../utils/safe-return-to");
const loginRateLimit = require("../middleware/login-rate-limit");

/**
 * Always render login with the values the view expects.
 * This prevents "X is not defined" and also preserves the inputs on failure.
 */
function renderLogin(
  req,
  res,
  { status = 200, error = null, email = "", orgId = "", remember = false, returnTo = "/tickets" } = {}
) {
  return res.status(status).render("login", {
    csrfToken: res.locals?.csrfToken ?? (req.csrfToken?.() ?? ""),
    currentUser: req.session?.user ?? null,
    error,
    email,
    orgId,
    remember,
    returnTo: safeReturnTo(returnTo),
  });
}

exports.getLogin = (req, res) => {
  const returnTo = safeReturnTo(req.query?.returnTo);
  return renderLogin(req, res, { returnTo });
};

exports.postLogin = async (req, res) => {
  const rawEmail = req.body?.email ?? "";
  const rawOrgId = req.body?.orgId ?? "";
  const password = req.body?.password ?? "";
  const remember = Boolean(req.body?.remember);

  const email = String(rawEmail).trim().toLowerCase();
  const orgId = String(rawOrgId).trim();

  const returnTo = safeReturnTo(req.body?.returnTo ?? req.query?.returnTo);

  if (loginRateLimit.isBlocked(req)) {
    return renderLogin(req, res, {
      status: 429,
      error: "Too many login attempts. Please wait a few minutes and try again.",
      email,
      orgId,
      remember,
      returnTo,
    });
  }

  // Basic validation
  if (!orgId || !email || !password) {
    return renderLogin(req, res, {
      status: 400,
      error: "Please enter Org ID, email, and password.",
      email,
      orgId,
      remember,
      returnTo,
    });
  }

  try {
    const [rows] = await pool.query(
      `SELECT id, organization_id, name, email, password_hash, role, is_active, must_change_password
       FROM users
       WHERE organization_id = ? AND email = ?
       LIMIT 1`,
      [orgId, email]
    );

    const user = rows[0];

    // Generic error message to avoid account enumeration
    if (!user || !user.is_active) {
      loginRateLimit.recordFailure(req);
      return renderLogin(req, res, {
        status: 401,
        error: "Invalid login.",
        email,
        orgId,
        remember,
        returnTo,
      });
    }

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      loginRateLimit.recordFailure(req);
      return renderLogin(req, res, {
        status: 401,
        error: "Invalid login.",
        email,
        orgId,
        remember,
        returnTo,
      });
    }

    loginRateLimit.clearSuccess(req);
    
    // Regenerate session to reduce session fixation risk
    return req.session.regenerate((regenErr) => {
      if (regenErr) {
        console.error(regenErr);
        return renderLogin(req, res, {
          status: 500,
          error: "Server error.",
          email,
          orgId,
          remember,
          returnTo,
        });
      }

      req.session.user = {
        id: user.id,
        organization_id: user.organization_id,
        name: user.name,
        email: user.email,
        role: user.role,
      };

      // Optional: extend cookie lifetime when "remember me" is checked
      // (Tune SESSION_MAX_AGE_MS in .env)
      if (remember) {
        req.session.cookie.maxAge = Number(process.env.SESSION_MAX_AGE_MS || 1000 * 60 * 60 * 24 * 30);
      }

      if (user.must_change_password) return res.redirect("/account/change-password");
      return res.redirect(returnTo);
    });
  } catch (e) {
    console.error(e);
    return renderLogin(req, res, { status: 500, error: "Server error.", email, orgId, remember, returnTo });
  }
};

exports.postLogout = (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("repair.sid");
    return res.redirect("/login");
  });
};
