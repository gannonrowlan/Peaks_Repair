const pool = require("../db/pool");
const { NotFoundError, ValidationError } = require("../utils/errors");

const ENTITY_TABLES = {
  user: "users",
  location: "locations",
  asset: "assets",
  part: "parts_catalog",
  vendor: "vendors",
  workRequest: "work_requests",
  pmPlan: "pm_plans",
  ticket: "tickets",
  purchaseOrder: "purchase_orders",
};

async function getOrgScopedEntity(organizationId, entityType, entityId, fields = ["id"]) {
  const table = ENTITY_TABLES[entityType];
  if (!table) throw new Error(`Unknown entity type: ${entityType}`);

  const selectFields = fields.join(", ");
  const [[row]] = await pool.query(
    `SELECT ${selectFields}
     FROM ${table}
     WHERE organization_id = ? AND id = ?
     LIMIT 1`,
    [organizationId, entityId]
  );

  return row || null;
}

async function requireOrgScopedEntity(
  organizationId,
  entityType,
  entityId,
  fields = ["id"],
  label = "Record"
) {
  const row = await getOrgScopedEntity(organizationId, entityType, entityId, fields);
  if (!row) {
    throw new NotFoundError(`${label} not found.`);
  }
  return row;
}

async function listActiveUsers(organizationId) {
  const [rows] = await pool.query(
    `SELECT id, name, email, role
     FROM users
     WHERE organization_id = ? AND is_active = 1
     ORDER BY name`,
    [organizationId]
  );

  return rows;
}

async function listLocationOptions(organizationId) {
  const [rows] = await pool.query(
    `SELECT id, name, code, parent_location_id
     FROM locations
     WHERE organization_id = ?
     ORDER BY name`,
    [organizationId]
  );

  return rows;
}

async function listAssetOptions(organizationId, { activeOnly = false } = {}) {
  const params = [organizationId];
  const filters = ["organization_id = ?"];

  if (activeOnly) {
    filters.push(`status NOT IN ('RETIRED', 'SALVAGE')`);
  }

  const [rows] = await pool.query(
    `SELECT id, asset_tag, equipment_name, serial_number, current_location_id, status
     FROM assets
     WHERE ${filters.join(" AND ")}
     ORDER BY equipment_name, asset_tag`,
    params
  );

  return rows;
}

async function listVendorOptions(organizationId) {
  const [rows] = await pool.query(
    `SELECT id, name, code
     FROM vendors
     WHERE organization_id = ? AND active = 1
     ORDER BY name`,
    [organizationId]
  );

  return rows;
}

async function listPartOptions(organizationId, { activeOnly = true } = {}) {
  const filters = ["p.organization_id = ?"];
  const params = [organizationId];

  if (activeOnly) {
    filters.push("p.active = 1");
  }

  const [rows] = await pool.query(
    `SELECT
        p.id,
        p.sku,
        p.part_name,
        p.quantity_on_hand,
        p.reorder_point,
        p.unit_cost,
        v.name AS vendor_name
     FROM parts_catalog p
     LEFT JOIN vendors v
       ON v.id = p.vendor_id
      AND v.organization_id = p.organization_id
     WHERE ${filters.join(" AND ")}
     ORDER BY p.part_name, p.sku`,
    params
  );

  return rows;
}

async function validateLocationHierarchy(organizationId, locationId, parentLocationId) {
  if (!parentLocationId) return;
  if (locationId && Number(locationId) === Number(parentLocationId)) {
    throw new ValidationError("A location cannot be its own parent.");
  }

  let cursor = parentLocationId;
  while (cursor) {
    const row = await requireOrgScopedEntity(
      organizationId,
      "location",
      cursor,
      ["id", "parent_location_id"],
      "Parent location"
    );

    if (locationId && Number(row.id) === Number(locationId)) {
      throw new ValidationError("This parent location would create a hierarchy loop.");
    }

    cursor = row.parent_location_id;
  }
}

async function validateAssetHierarchy(organizationId, assetId, parentAssetId) {
  if (!parentAssetId) return;
  if (assetId && Number(assetId) === Number(parentAssetId)) {
    throw new ValidationError("An asset cannot be its own parent.");
  }

  let cursor = parentAssetId;
  while (cursor) {
    const row = await requireOrgScopedEntity(
      organizationId,
      "asset",
      cursor,
      ["id", "parent_asset_id"],
      "Parent asset"
    );

    if (assetId && Number(row.id) === Number(assetId)) {
      throw new ValidationError("This parent asset would create a hierarchy loop.");
    }

    cursor = row.parent_asset_id;
  }
}

module.exports = {
  getOrgScopedEntity,
  requireOrgScopedEntity,
  listActiveUsers,
  listLocationOptions,
  listAssetOptions,
  listVendorOptions,
  listPartOptions,
  validateLocationHierarchy,
  validateAssetHierarchy,
};
