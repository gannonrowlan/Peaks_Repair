const pool = require("../db/pool");

function stringifyDetails(details) {
  if (!details) return null;
  return JSON.stringify(details);
}

async function logAudit(
  {
    organizationId,
    entityType,
    entityId = null,
    action,
    summary,
    details = null,
    userId = null,
    ipAddress = null,
  },
  executor = pool
) {
  await executor.query(
    `INSERT INTO audit_logs (
      organization_id,
      entity_type,
      entity_id,
      action,
      summary,
      details_json,
      user_id,
      ip_address
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      organizationId,
      entityType,
      entityId,
      action,
      summary,
      stringifyDetails(details),
      userId,
      ipAddress,
    ]
  );
}

async function listAuditForEntity({ organizationId, entityType, entityId, limit = 50 }) {
  const [rows] = await pool.query(
    `SELECT
        a.*,
        u.name AS user_name
     FROM audit_logs a
     LEFT JOIN users u
       ON u.id = a.user_id
      AND u.organization_id = a.organization_id
     WHERE a.organization_id = ?
       AND a.entity_type = ?
       AND a.entity_id = ?
     ORDER BY a.created_at DESC
     LIMIT ?`,
    [organizationId, entityType, entityId, limit]
  );

  return rows.map((row) => ({
    ...row,
    details:
      row.details_json && typeof row.details_json === "string"
        ? JSON.parse(row.details_json)
        : row.details_json,
  }));
}

module.exports = {
  logAudit,
  listAuditForEntity,
};
