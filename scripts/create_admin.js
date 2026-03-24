require("dotenv").config();
const bcrypt = require("bcrypt");
const pool = require("../db/pool");

function requireEnv(name) {
  const value = String(process.env[name] || "").trim();
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

(async () => {
  try {
    const orgId = Number(requireEnv("ADMIN_ORG_ID"));
    const name = requireEnv("ADMIN_NAME");
    const email = requireEnv("ADMIN_EMAIL").toLowerCase();
    const password = requireEnv("ADMIN_PASSWORD");

    if (!Number.isInteger(orgId) || orgId <= 0) {
      throw new Error("ADMIN_ORG_ID must be a positive integer");
    }

    if (password.length < 12) {
      throw new Error("ADMIN_PASSWORD must be at least 12 characters");
    }

    const hash = await bcrypt.hash(password, 12);

    await pool.query(
      `INSERT INTO users (organization_id, name, email, password_hash, role, is_active, must_change_password, created_at)
       VALUES (?, ?, ?, ?, 'ADMIN', 1, 1, NOW())`,
      [orgId, name, email, hash]
    );

    console.log(`Admin created for org ${orgId}: ${email}`);
    console.log("User will be forced to change password on first login.");
    process.exit(0);
  } catch (error) {
    console.error(error.message || error);
    process.exit(1);
  }
})();
