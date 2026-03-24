const bcrypt = require("bcrypt");
const pool = require("../db/pool");

const ALLOWED_ROLES = new Set(["OWNER", "ADMIN", "MANAGER", "TECH", "VIEWER"]);
const ROLE_RANK = {
  OWNER: 5,
  ADMIN: 4,
  MANAGER: 3,
  TECH: 2,
  VIEWER: 1,
};

function orgId(req) {
  return req.session.user.organization_id;
}
function isOwner(req) {
  return req.session?.user?.role === "OWNER";
}
function roleRank(role) {
  return ROLE_RANK[String(role || "").toUpperCase()] || 0;
}
function canManageRole(actorRole, targetRole) {
  const actor = String(actorRole || "").toUpperCase();
  const target = String(targetRole || "").toUpperCase();

  if (actor === "OWNER") return true;
  if (actor === "ADMIN") return ["MANAGER", "TECH", "VIEWER"].includes(target);
  if (actor === "MANAGER") return ["TECH", "VIEWER"].includes(target);
  return false;
}
function normalizeEmail(email) {
  return (email || "").trim().toLowerCase();
}

function rolesForActor(actorRole) {
  const actor = String(actorRole || "").toUpperCase();
  if (actor === "OWNER") return ["OWNER", "ADMIN", "MANAGER", "TECH", "VIEWER"];
  if (actor === "ADMIN") return ["MANAGER", "TECH", "VIEWER"];
  if (actor === "MANAGER") return ["TECH", "VIEWER"];
  return [];
}

function renderNewUser(req, res, {
  status = 200,
  error = null,
  form = {},
} = {}) {
  const actorRole = req.session?.user?.role;
  const roles = rolesForActor(actorRole);
  const fallbackRole = roles[0] || "TECH";

  return res.status(status).render("admin/new_user", {
    error,
    roles,
    name: form.name || "",
    email: form.email || "",
    role: form.role || fallbackRole,
  });
}

function isLikelyEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

exports.listUsers = async (req, res) => {
  const organization_id = orgId(req);

  const [users] = await pool.query(
    `SELECT id, name, email, role, is_active, must_change_password, created_at
     FROM users
     WHERE organization_id = ?
     ORDER BY role='OWNER' DESC, role='ADMIN' DESC, role='MANAGER' DESC, name`,
    [organization_id]
  );

  return res.render("admin/users", { users });
};

exports.getNewUser = async (req, res) => {
  return renderNewUser(req, res);
};

exports.postNewUser = async (req, res) => {
  const organization_id = orgId(req);
  const actorRole = req.session?.user?.role;

  let { name, email, role, password } = req.body;
  name = (name || "").trim();
  email = normalizeEmail(email);
  role = (role || "").trim().toUpperCase();
  password = password || "";

  // role enforcement
  if (!ALLOWED_ROLES.has(role)) role = "TECH";

  if (!canManageRole(actorRole, role)) {
    return renderNewUser(req, res, {
      status: 403,
      error: "You do not have permission to create that role.",
      form: { name, email, role },
    });
  }
  // Only OWNER can create an OWNER
  if (role === "OWNER" && !isOwner(req)) {
    return renderNewUser(req, res, {
      status: 403,
      error: "Only the OWNER can create another OWNER.",
      form: { name, email, role },
    });
  }

  // Optional: only 1 OWNER per org
  if (role === "OWNER") {
    const [[existingOwner]] = await pool.query(
      `SELECT id FROM users WHERE organization_id = ? AND role = 'OWNER' LIMIT 1`,
      [organization_id]
    );
    if (existingOwner) {
      return renderNewUser(req, res, {
        status: 400,
        error: "This organization already has an OWNER.",
        form: { name, email, role },
      });
    }
  }

  if (name.length < 2 || name.length > 120) {
    return renderNewUser(req, res, {
      status: 400,
      error: "Name must be between 2 and 120 characters.",
      form: { name, email, role },
    });
  }
  if (email.length < 5 || email.length > 190 || !isLikelyEmail(email)) {
    return renderNewUser(req, res, {
      status: 400,
      error: "Please enter a valid email address.",
      form: { name, email, role },
    });
  }
  if (password.length < 8) {
    return renderNewUser(req, res, {
      status: 400,
      error: "Password must be at least 8 characters.",
      form: { name, email, role },
    });
  }

  // block duplicate email within org
  const [[existing]] = await pool.query(
    `SELECT id FROM users WHERE organization_id = ? AND email = ? LIMIT 1`,
    [organization_id, email]
  );
  if (existing) {
    return renderNewUser(req, res, {
      status: 400,
      error: "A user with that email already exists in this org.",
      form: { name, email, role },
    });
  }

  const hash = await bcrypt.hash(password, 12);

  await pool.query(
    `INSERT INTO users (organization_id, name, email, password_hash, role, is_active, must_change_password, created_at)
     VALUES (?, ?, ?, ?, ?, 1, 1, NOW())`,
    [organization_id, name, email, hash, role]
  );

  return res.redirect("/admin/users");
};

exports.toggleActive = async (req, res) => {
  const organization_id = orgId(req);
  const targetUserId = Number(req.params.id);
  const currentUserId = req.session.user.id;
  const actorRole = req.session?.user?.role;

  if (!Number.isInteger(targetUserId)) return res.status(400).send("Bad user id");

  // Prevent disabling the OWNER account (safety)
  const [[target]] = await pool.query(
    `SELECT id, role, is_active FROM users WHERE organization_id = ? AND id = ? LIMIT 1`,
    [organization_id, targetUserId]
  );
  if (!target) return res.status(404).send("User not found");

  if (target.role === "OWNER") {
    return res.status(400).send("The OWNER account cannot be deactivated.");
  }

  if (!canManageRole(actorRole, target.role) || roleRank(target.role) >= roleRank(actorRole)) {
    return res.status(403).send("You do not have permission to modify that user.");
  }
  
  // Prevent self-disable
  if (targetUserId === currentUserId) {
    return res.status(400).send("You cannot deactivate your own account.");
  }

  await pool.query(
    `UPDATE users
     SET is_active = CASE WHEN is_active = 1 THEN 0 ELSE 1 END
     WHERE organization_id = ? AND id = ?`,
    [organization_id, targetUserId]
  );

  return res.redirect("/admin/users");
};
