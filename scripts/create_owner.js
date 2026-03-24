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

function optionalEnv(name) {
  const value = String(process.env[name] || "").trim();
  return value || null;
}

function normalizeEmail(email) {
  return (email || "").trim().toLowerCase();
}

function parseOptionalPositiveInt(value) {
  if (value == null || String(value).trim() === "") return null;

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error("ORG_ID must be a positive integer when provided");
  }

  return parsed;
}

(async () => {
  let conn;

  try {
    const requestedOrgId = parseOptionalPositiveInt(process.env.ORG_ID);
    const requestedOrgName =
      optionalEnv("OWNER_ORG_NAME") ||
      optionalEnv("ORG_NAME") ||
      "Repair Shop";

    const name = requireEnv("OWNER_NAME");
    const email = normalizeEmail(requireEnv("OWNER_EMAIL"));
    const password = requireEnv("OWNER_PASSWORD");

    if (password.length < 12) {
      throw new Error("OWNER_PASSWORD must be at least 12 characters");
    }

    conn = await pool.getConnection();
    await conn.beginTransaction();

    let organization;
    let createdOrganization = false;

    if (requestedOrgId) {
      const [[existingOrg]] = await conn.query(
        `SELECT id, name
         FROM organizations
         WHERE id = ?
         LIMIT 1
         FOR UPDATE`,
        [requestedOrgId]
      );

      if (existingOrg) {
        organization = existingOrg;
      } else {
        await conn.query(
          `INSERT INTO organizations (id, name, created_at)
           VALUES (?, ?, NOW())`,
          [requestedOrgId, requestedOrgName]
        );

        organization = {
          id: requestedOrgId,
          name: requestedOrgName,
        };
        createdOrganization = true;
      }
    } else {
      const [orgResult] = await conn.query(
        `INSERT INTO organizations (name, created_at)
         VALUES (?, NOW())`,
        [requestedOrgName]
      );

      organization = {
        id: orgResult.insertId,
        name: requestedOrgName,
      };
      createdOrganization = true;
    }

    const [[existingOwner]] = await conn.query(
      `SELECT id
       FROM users
       WHERE organization_id = ? AND role = 'OWNER'
       LIMIT 1
       FOR UPDATE`,
      [organization.id]
    );

    if (existingOwner) {
      console.log("An OWNER already exists for this org.");
      console.log("Org ID:", organization.id);
      console.log("Organization:", organization.name);
      await conn.rollback();
      process.exit(0);
    }

    const passwordHash = await bcrypt.hash(password, 12);

    await conn.query(
      `INSERT INTO users (
        organization_id,
        name,
        email,
        password_hash,
        role,
        is_active,
        must_change_password,
        created_at
      ) VALUES (?, ?, ?, ?, 'OWNER', 1, 1, NOW())`,
      [organization.id, name, email, passwordHash]
    );

    await conn.commit();

    if (createdOrganization) {
      console.log("Organization created.");
      console.log("Organization:", organization.name);
    } else {
      console.log("Using existing organization:", organization.name);
    }

    console.log("OWNER created.");
    console.log("Org ID (enter this at login):", organization.id);
    console.log("Email:", email);
    console.log("User will be forced to change password on first login.");
    process.exit(0);
  } catch (error) {
    if (conn) {
      try {
        await conn.rollback();
      } catch (rollbackError) {
        console.error("Rollback failed:", rollbackError.message || rollbackError);
      }
    }

    console.error(error.message || error);
    process.exit(1);
  } finally {
    if (conn) conn.release();
  }
})();
