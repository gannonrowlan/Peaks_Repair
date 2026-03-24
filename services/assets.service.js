const crypto = require("crypto");
const pool = require("../db/pool");
const {
  ASSET_CONDITION_VALUES,
  ASSET_STATUS_VALUES,
} = require("./constants");
const { logAudit, listAuditForEntity } = require("./audit.service");
const {
  escapeLike,
  ensureEnum,
  normalizeOptionalString,
  normalizeRequiredString,
  parseDateOnly,
  parseDecimal,
  parseNullablePositiveInt,
} = require("./input-utils");
const {
  requireOrgScopedEntity,
  validateAssetHierarchy,
} = require("./org-access.service");
const { ConflictError, NotFoundError } = require("../utils/errors");

function makeQrCodeValue() {
  return `asset:${crypto.randomUUID()}`;
}

function mapAssetInput(body) {
  return {
    assetTag: normalizeRequiredString(body.asset_tag, "Asset tag", 100, 1),
    equipmentName: normalizeRequiredString(body.equipment_name, "Equipment name", 255, 2),
    serialNumber: normalizeOptionalString(body.serial_number, 120),
    manufacturer: normalizeOptionalString(body.manufacturer, 160),
    model: normalizeOptionalString(body.model, 160),
    department: normalizeOptionalString(body.department, 80),
    status: ensureEnum(
      body.status || "IN_SERVICE",
      ASSET_STATUS_VALUES,
      "Asset status",
      "IN_SERVICE"
    ),
    condition: ensureEnum(
      body.condition || "GOOD",
      ASSET_CONDITION_VALUES,
      "Asset condition",
      "GOOD"
    ),
    purchaseDate: parseDateOnly(body.purchase_date, "Purchase date"),
    purchasePrice: parseDecimal(body.purchase_price, "Purchase price", { min: 0 }),
    currentLocationId: parseNullablePositiveInt(body.current_location_id, "Current location"),
    parentAssetId: parseNullablePositiveInt(body.parent_asset_id, "Parent asset"),
    notes: normalizeOptionalString(body.notes),
    qrCodeValue: normalizeOptionalString(body.qr_code_value, 160) || makeQrCodeValue(),
  };
}

async function ensureUniqueAssetTag(organizationId, assetTag, assetId = null) {
  const params = [organizationId, assetTag];
  let sql =
    `SELECT id
     FROM assets
     WHERE organization_id = ? AND asset_tag = ?`;

  if (assetId) {
    sql += ` AND id <> ?`;
    params.push(assetId);
  }

  sql += ` LIMIT 1`;

  const [[existing]] = await pool.query(sql, params);
  if (existing) {
    throw new ConflictError("That asset tag is already in use for this organization.");
  }
}

async function ensureUniqueQrCode(organizationId, qrCodeValue, assetId = null) {
  const params = [organizationId, qrCodeValue];
  let sql =
    `SELECT id
     FROM assets
     WHERE organization_id = ? AND qr_code_value = ?`;

  if (assetId) {
    sql += ` AND id <> ?`;
    params.push(assetId);
  }

  sql += ` LIMIT 1`;

  const [[existing]] = await pool.query(sql, params);
  if (existing) {
    throw new ConflictError("That QR code value is already in use for this organization.");
  }
}

async function listAssets(
  organizationId,
  {
    q = "",
    status = "",
    location = "",
    sort = "updated",
    dir = "desc",
  } = {}
) {
  const filters = ["a.organization_id = ?"];
  const params = [organizationId];

  if (q) {
    const like = `%${escapeLike(q)}%`;
    filters.push(`(
      a.asset_tag LIKE ? ESCAPE '\\'
      OR a.equipment_name LIKE ? ESCAPE '\\'
      OR a.serial_number LIKE ? ESCAPE '\\'
      OR a.manufacturer LIKE ? ESCAPE '\\'
      OR a.model LIKE ? ESCAPE '\\'
    )`);
    params.push(like, like, like, like, like);
  }

  if (status && ASSET_STATUS_VALUES.has(String(status).toUpperCase())) {
    filters.push(`a.status = ?`);
    params.push(String(status).toUpperCase());
  }

  if (location) {
    const locationId = Number(location);
    if (Number.isInteger(locationId) && locationId > 0) {
      filters.push(`a.current_location_id = ?`);
      params.push(locationId);
    }
  }

  const sortMap = {
    asset_tag: "a.asset_tag",
    equipment_name: "a.equipment_name",
    status: "a.status",
    location: "location_name",
    updated: "a.updated_at",
  };

  const sortColumn = sortMap[sort] || sortMap.updated;
  const sortDirection = String(dir).toLowerCase() === "asc" ? "ASC" : "DESC";

  const [rows] = await pool.query(
    `SELECT
        a.*,
        l.name AS location_name,
        p.asset_tag AS parent_asset_tag,
        p.equipment_name AS parent_equipment_name,
        COUNT(DISTINCT t.id) AS ticket_count
     FROM assets a
     LEFT JOIN locations l
       ON l.id = a.current_location_id
      AND l.organization_id = a.organization_id
     LEFT JOIN assets p
       ON p.id = a.parent_asset_id
      AND p.organization_id = a.organization_id
     LEFT JOIN tickets t
       ON t.asset_id = a.id
      AND t.organization_id = a.organization_id
     WHERE ${filters.join(" AND ")}
     GROUP BY a.id
     ORDER BY ${sortColumn} ${sortDirection}, a.id DESC
     LIMIT 200`,
    params
  );

  return rows;
}

async function getAssetDetail(organizationId, assetId) {
  const [[asset]] = await pool.query(
    `SELECT
        a.*,
        l.name AS location_name,
        l.code AS location_code,
        p.asset_tag AS parent_asset_tag,
        p.equipment_name AS parent_equipment_name
     FROM assets a
     LEFT JOIN locations l
       ON l.id = a.current_location_id
      AND l.organization_id = a.organization_id
     LEFT JOIN assets p
       ON p.id = a.parent_asset_id
      AND p.organization_id = a.organization_id
     WHERE a.organization_id = ? AND a.id = ?
     LIMIT 1`,
    [organizationId, assetId]
  );

  if (!asset) {
    throw new NotFoundError("Asset not found.");
  }

  const [children] = await pool.query(
    `SELECT id, asset_tag, equipment_name, status
     FROM assets
     WHERE organization_id = ? AND parent_asset_id = ?
     ORDER BY equipment_name, asset_tag`,
    [organizationId, asset.id]
  );

  const [ticketHistory] = await pool.query(
    `SELECT
        t.id,
        t.equipment_name,
        t.status,
        t.priority,
        t.updated_at,
        wr.id AS work_request_id,
        pm.id AS pm_plan_id
     FROM tickets t
     LEFT JOIN work_requests wr
       ON wr.id = t.work_request_id
      AND wr.organization_id = t.organization_id
     LEFT JOIN pm_plans pm
       ON pm.id = t.pm_plan_id
      AND pm.organization_id = t.organization_id
     WHERE t.organization_id = ? AND t.asset_id = ?
     ORDER BY t.updated_at DESC
     LIMIT 50`,
    [organizationId, asset.id]
  );

  const audit = await listAuditForEntity({
    organizationId,
    entityType: "ASSET",
    entityId: asset.id,
  });

  return {
    asset,
    children,
    ticketHistory,
    audit,
  };
}

async function getAssetByQrCode(organizationId, qrCodeValue) {
  const [[asset]] = await pool.query(
    `SELECT id, asset_tag, equipment_name
     FROM assets
     WHERE organization_id = ? AND qr_code_value = ?
     LIMIT 1`,
    [organizationId, qrCodeValue]
  );

  return asset || null;
}

async function createAsset({ organizationId, userId, body, ipAddress }) {
  const fields = mapAssetInput(body);

  if (fields.currentLocationId) {
    await requireOrgScopedEntity(
      organizationId,
      "location",
      fields.currentLocationId,
      ["id"],
      "Location"
    );
  }

  if (fields.parentAssetId) {
    await requireOrgScopedEntity(
      organizationId,
      "asset",
      fields.parentAssetId,
      ["id"],
      "Parent asset"
    );
  }

  await validateAssetHierarchy(organizationId, null, fields.parentAssetId);
  await ensureUniqueAssetTag(organizationId, fields.assetTag);
  await ensureUniqueQrCode(organizationId, fields.qrCodeValue);

  const [result] = await pool.query(
    `INSERT INTO assets (
      organization_id,
      asset_tag,
      equipment_name,
      serial_number,
      manufacturer,
      model,
      department,
      status,
      \`condition\`,
      purchase_date,
      purchase_price,
      current_location_id,
      parent_asset_id,
      notes,
      qr_code_value
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      organizationId,
      fields.assetTag,
      fields.equipmentName,
      fields.serialNumber,
      fields.manufacturer,
      fields.model,
      fields.department,
      fields.status,
      fields.condition,
      fields.purchaseDate,
      fields.purchasePrice,
      fields.currentLocationId,
      fields.parentAssetId,
      fields.notes,
      fields.qrCodeValue,
    ]
  );

  await logAudit({
    organizationId,
    entityType: "ASSET",
    entityId: result.insertId,
    action: "CREATED",
    summary: "Asset created.",
    details: {
      assetTag: fields.assetTag,
      status: fields.status,
      locationId: fields.currentLocationId,
      parentAssetId: fields.parentAssetId,
    },
    userId,
    ipAddress,
  });

  return result.insertId;
}

async function updateAsset({ organizationId, assetId, userId, body, ipAddress }) {
  await requireOrgScopedEntity(organizationId, "asset", assetId, ["id"], "Asset");
  const fields = mapAssetInput(body);

  if (fields.currentLocationId) {
    await requireOrgScopedEntity(
      organizationId,
      "location",
      fields.currentLocationId,
      ["id"],
      "Location"
    );
  }

  if (fields.parentAssetId) {
    await requireOrgScopedEntity(
      organizationId,
      "asset",
      fields.parentAssetId,
      ["id"],
      "Parent asset"
    );
  }

  await validateAssetHierarchy(organizationId, assetId, fields.parentAssetId);
  await ensureUniqueAssetTag(organizationId, fields.assetTag, assetId);
  await ensureUniqueQrCode(organizationId, fields.qrCodeValue, assetId);

  await pool.query(
    `UPDATE assets
     SET asset_tag = ?,
         equipment_name = ?,
         serial_number = ?,
         manufacturer = ?,
         model = ?,
         department = ?,
         status = ?,
         \`condition\` = ?,
         purchase_date = ?,
         purchase_price = ?,
         current_location_id = ?,
         parent_asset_id = ?,
         notes = ?,
         qr_code_value = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE organization_id = ? AND id = ?
     LIMIT 1`,
    [
      fields.assetTag,
      fields.equipmentName,
      fields.serialNumber,
      fields.manufacturer,
      fields.model,
      fields.department,
      fields.status,
      fields.condition,
      fields.purchaseDate,
      fields.purchasePrice,
      fields.currentLocationId,
      fields.parentAssetId,
      fields.notes,
      fields.qrCodeValue,
      organizationId,
      assetId,
    ]
  );

  await logAudit({
    organizationId,
    entityType: "ASSET",
    entityId: assetId,
    action: "UPDATED",
    summary: "Asset updated.",
    details: {
      assetTag: fields.assetTag,
      status: fields.status,
      locationId: fields.currentLocationId,
      parentAssetId: fields.parentAssetId,
    },
    userId,
    ipAddress,
  });
}

module.exports = {
  listAssets,
  getAssetDetail,
  getAssetByQrCode,
  createAsset,
  updateAsset,
};
