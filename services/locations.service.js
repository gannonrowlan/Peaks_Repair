const pool = require("../db/pool");
const { logAudit, listAuditForEntity } = require("./audit.service");
const {
  escapeLike,
  normalizeOptionalString,
  normalizeRequiredString,
  parseNullablePositiveInt,
} = require("./input-utils");
const {
  requireOrgScopedEntity,
  validateLocationHierarchy,
} = require("./org-access.service");
const { ConflictError } = require("../utils/errors");

async function listLocations(organizationId, { q = "" } = {}) {
  const filters = ["l.organization_id = ?"];
  const params = [organizationId];

  if (q) {
    const like = `%${escapeLike(q)}%`;
    filters.push(`(l.name LIKE ? ESCAPE '\\' OR l.code LIKE ? ESCAPE '\\')`);
    params.push(like, like);
  }

  const [rows] = await pool.query(
    `SELECT
        l.*,
        p.name AS parent_location_name,
        COUNT(DISTINCT a.id) AS asset_count
     FROM locations l
     LEFT JOIN locations p
       ON p.id = l.parent_location_id
      AND p.organization_id = l.organization_id
     LEFT JOIN assets a
       ON a.current_location_id = l.id
      AND a.organization_id = l.organization_id
     WHERE ${filters.join(" AND ")}
     GROUP BY l.id
     ORDER BY COALESCE(p.name, ''), l.name`,
    params
  );

  return rows;
}

async function getLocationDetail(organizationId, locationId) {
  const location = await requireOrgScopedEntity(
    organizationId,
    "location",
    locationId,
    ["*"],
    "Location"
  );

  const [[parent]] = location.parent_location_id
    ? await pool.query(
        `SELECT id, name, code
         FROM locations
         WHERE organization_id = ? AND id = ?
         LIMIT 1`,
        [organizationId, location.parent_location_id]
      )
    : [[null]];

  const [children] = await pool.query(
    `SELECT id, name, code
     FROM locations
     WHERE organization_id = ? AND parent_location_id <=> ?
     ORDER BY name`,
    [organizationId, location.id]
  );

  const [assets] = await pool.query(
    `SELECT id, asset_tag, equipment_name, status
     FROM assets
     WHERE organization_id = ? AND current_location_id = ?
     ORDER BY equipment_name, asset_tag`,
    [organizationId, location.id]
  );

  const audit = await listAuditForEntity({
    organizationId,
    entityType: "LOCATION",
    entityId: location.id,
  });

  return {
    location,
    parent,
    children,
    assets,
    audit,
  };
}

async function ensureUniqueCode(organizationId, code, locationId = null) {
  if (!code) return;

  const params = [organizationId, code];
  let sql =
    `SELECT id
     FROM locations
     WHERE organization_id = ? AND code = ?`;

  if (locationId) {
    sql += ` AND id <> ?`;
    params.push(locationId);
  }

  sql += ` LIMIT 1`;

  const [[existing]] = await pool.query(sql, params);
  if (existing) {
    throw new ConflictError("That location code is already in use for this organization.");
  }
}

function mapLocationInput(body) {
  return {
    name: normalizeRequiredString(body.name, "Location name", 160, 2),
    code: normalizeOptionalString(body.code, 60),
    parentLocationId: parseNullablePositiveInt(body.parent_location_id, "Parent location"),
    notes: normalizeOptionalString(body.notes),
  };
}

async function createLocation({ organizationId, userId, body, ipAddress }) {
  const fields = mapLocationInput(body);

  if (fields.parentLocationId) {
    await requireOrgScopedEntity(
      organizationId,
      "location",
      fields.parentLocationId,
      ["id"],
      "Parent location"
    );
  }

  await validateLocationHierarchy(organizationId, null, fields.parentLocationId);
  await ensureUniqueCode(organizationId, fields.code);

  const [result] = await pool.query(
    `INSERT INTO locations (
      organization_id,
      name,
      code,
      parent_location_id,
      notes
    ) VALUES (?, ?, ?, ?, ?)`,
    [
      organizationId,
      fields.name,
      fields.code,
      fields.parentLocationId,
      fields.notes,
    ]
  );

  await logAudit({
    organizationId,
    entityType: "LOCATION",
    entityId: result.insertId,
    action: "CREATED",
    summary: "Location created.",
    details: {
      code: fields.code,
      parentLocationId: fields.parentLocationId,
    },
    userId,
    ipAddress,
  });

  return result.insertId;
}

async function updateLocation({ organizationId, locationId, userId, body, ipAddress }) {
  await requireOrgScopedEntity(organizationId, "location", locationId, ["id"], "Location");
  const fields = mapLocationInput(body);

  if (fields.parentLocationId) {
    await requireOrgScopedEntity(
      organizationId,
      "location",
      fields.parentLocationId,
      ["id"],
      "Parent location"
    );
  }

  await validateLocationHierarchy(organizationId, locationId, fields.parentLocationId);
  await ensureUniqueCode(organizationId, fields.code, locationId);

  await pool.query(
    `UPDATE locations
     SET name = ?,
         code = ?,
         parent_location_id = ?,
         notes = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE organization_id = ? AND id = ?
     LIMIT 1`,
    [
      fields.name,
      fields.code,
      fields.parentLocationId,
      fields.notes,
      organizationId,
      locationId,
    ]
  );

  await logAudit({
    organizationId,
    entityType: "LOCATION",
    entityId: locationId,
    action: "UPDATED",
    summary: "Location updated.",
    details: {
      code: fields.code,
      parentLocationId: fields.parentLocationId,
    },
    userId,
    ipAddress,
  });
}

module.exports = {
  listLocations,
  getLocationDetail,
  createLocation,
  updateLocation,
};
