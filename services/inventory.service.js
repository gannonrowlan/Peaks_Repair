const pool = require("../db/pool");
const {
  INVENTORY_TRANSACTION_TYPE_VALUES,
  PURCHASE_ORDER_STATUS_VALUES,
} = require("./constants");
const { logAudit, listAuditForEntity } = require("./audit.service");
const {
  escapeLike,
  ensureEnum,
  normalizeEmail,
  normalizeOptionalString,
  normalizeRequiredString,
  parseBoolean,
  parseDecimal,
  parseNullablePositiveInt,
} = require("./input-utils");
const { addTicketActivity, ensureTicketAccessible } = require("./tickets.service");
const { requireOrgScopedEntity } = require("./org-access.service");
const { ConflictError, NotFoundError, ValidationError } = require("../utils/errors");

function mapVendorInput(body) {
  return {
    name: normalizeRequiredString(body.name, "Vendor name", 180, 2),
    code: normalizeOptionalString(body.code, 60),
    contactName: normalizeOptionalString(body.contact_name, 120),
    contactEmail: normalizeEmail(body.contact_email),
    phone: normalizeOptionalString(body.phone, 60),
    notes: normalizeOptionalString(body.notes),
    active: parseBoolean(body.active),
  };
}

function mapPartInput(body) {
  return {
    sku: normalizeRequiredString(body.sku, "SKU", 100, 1),
    partName: normalizeRequiredString(body.part_name, "Part name", 180, 2),
    manufacturer: normalizeOptionalString(body.manufacturer, 160),
    vendorId: parseNullablePositiveInt(body.vendor_id, "Vendor"),
    quantityOnHand:
      parseDecimal(body.quantity_on_hand, "Quantity on hand", { min: 0 }) || 0,
    reorderPoint:
      parseDecimal(body.reorder_point, "Reorder point", { min: 0 }) || 0,
    unitCost: parseDecimal(body.unit_cost, "Unit cost", { min: 0 }),
    storageLocation: normalizeOptionalString(body.storage_location, 120),
    notes: normalizeOptionalString(body.notes),
    active: parseBoolean(body.active),
  };
}

function mapPurchaseOrderInput(body) {
  return {
    poNumber: normalizeRequiredString(body.po_number, "PO number", 80, 1),
    vendorId: parseNullablePositiveInt(body.vendor_id, "Vendor"),
    status: ensureEnum(
      body.status || "DRAFT",
      PURCHASE_ORDER_STATUS_VALUES,
      "Purchase order status",
      "DRAFT"
    ),
    notes: normalizeOptionalString(body.notes),
  };
}

function mapPurchaseOrderItemInput(body) {
  return {
    partId: parseNullablePositiveInt(body.part_id, "Part"),
    quantityOrdered: parseDecimal(body.quantity_ordered, "Quantity ordered", {
      required: true,
      min: 0.01,
    }),
    unitCost: parseDecimal(body.unit_cost, "Unit cost", { min: 0 }),
  };
}

async function ensureUniqueVendorCode(organizationId, code, vendorId = null) {
  if (!code) return;

  const params = [organizationId, code];
  let sql =
    `SELECT id
     FROM vendors
     WHERE organization_id = ? AND code = ?`;

  if (vendorId) {
    sql += ` AND id <> ?`;
    params.push(vendorId);
  }

  sql += ` LIMIT 1`;

  const [[existing]] = await pool.query(sql, params);
  if (existing) {
    throw new ConflictError("That vendor code is already in use for this organization.");
  }
}

async function ensureUniqueSku(organizationId, sku, partId = null) {
  const params = [organizationId, sku];
  let sql =
    `SELECT id
     FROM parts_catalog
     WHERE organization_id = ? AND sku = ?`;

  if (partId) {
    sql += ` AND id <> ?`;
    params.push(partId);
  }

  sql += ` LIMIT 1`;

  const [[existing]] = await pool.query(sql, params);
  if (existing) {
    throw new ConflictError("That SKU is already in use for this organization.");
  }
}

async function ensureUniquePoNumber(organizationId, poNumber, purchaseOrderId = null) {
  const params = [organizationId, poNumber];
  let sql =
    `SELECT id
     FROM purchase_orders
     WHERE organization_id = ? AND po_number = ?`;

  if (purchaseOrderId) {
    sql += ` AND id <> ?`;
    params.push(purchaseOrderId);
  }

  sql += ` LIMIT 1`;

  const [[existing]] = await pool.query(sql, params);
  if (existing) {
    throw new ConflictError("That PO number is already in use for this organization.");
  }
}

async function listVendors(organizationId, { q = "" } = {}) {
  const filters = ["v.organization_id = ?"];
  const params = [organizationId];

  if (q) {
    const like = `%${escapeLike(q)}%`;
    filters.push(`(
      v.name LIKE ? ESCAPE '\\'
      OR v.code LIKE ? ESCAPE '\\'
      OR v.contact_email LIKE ? ESCAPE '\\'
    )`);
    params.push(like, like, like);
  }

  const [rows] = await pool.query(
    `SELECT
        v.*,
        COUNT(DISTINCT p.id) AS part_count,
        COUNT(DISTINCT po.id) AS purchase_order_count
     FROM vendors v
     LEFT JOIN parts_catalog p
       ON p.vendor_id = v.id
      AND p.organization_id = v.organization_id
     LEFT JOIN purchase_orders po
       ON po.vendor_id = v.id
      AND po.organization_id = v.organization_id
     WHERE ${filters.join(" AND ")}
     GROUP BY v.id
     ORDER BY v.active DESC, v.name`,
    params
  );

  return rows;
}

async function getVendorDetail(organizationId, vendorId) {
  const vendor = await requireOrgScopedEntity(
    organizationId,
    "vendor",
    vendorId,
    ["*"],
    "Vendor"
  );

  const [parts] = await pool.query(
    `SELECT id, sku, part_name, quantity_on_hand, active
     FROM parts_catalog
     WHERE organization_id = ? AND vendor_id = ?
     ORDER BY part_name, sku`,
    [organizationId, vendor.id]
  );

  const [purchaseOrders] = await pool.query(
    `SELECT id, po_number, status, created_at, ordered_at, received_at
     FROM purchase_orders
     WHERE organization_id = ? AND vendor_id = ?
     ORDER BY created_at DESC
     LIMIT 25`,
    [organizationId, vendor.id]
  );

  const audit = await listAuditForEntity({
    organizationId,
    entityType: "VENDOR",
    entityId: vendor.id,
  });

  return {
    vendor,
    parts,
    purchaseOrders,
    audit,
  };
}

async function createVendor({ organizationId, userId, body, ipAddress }) {
  const fields = mapVendorInput(body);
  await ensureUniqueVendorCode(organizationId, fields.code);

  const [result] = await pool.query(
    `INSERT INTO vendors (
      organization_id,
      name,
      code,
      contact_name,
      contact_email,
      phone,
      notes,
      active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      organizationId,
      fields.name,
      fields.code,
      fields.contactName,
      fields.contactEmail,
      fields.phone,
      fields.notes,
      fields.active ? 1 : 0,
    ]
  );

  await logAudit({
    organizationId,
    entityType: "VENDOR",
    entityId: result.insertId,
    action: "CREATED",
    summary: "Vendor created.",
    details: {
      code: fields.code,
      active: fields.active,
    },
    userId,
    ipAddress,
  });

  return result.insertId;
}

async function updateVendor({ organizationId, vendorId, userId, body, ipAddress }) {
  await requireOrgScopedEntity(organizationId, "vendor", vendorId, ["id"], "Vendor");
  const fields = mapVendorInput(body);
  await ensureUniqueVendorCode(organizationId, fields.code, vendorId);

  await pool.query(
    `UPDATE vendors
     SET name = ?,
         code = ?,
         contact_name = ?,
         contact_email = ?,
         phone = ?,
         notes = ?,
         active = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE organization_id = ? AND id = ?
     LIMIT 1`,
    [
      fields.name,
      fields.code,
      fields.contactName,
      fields.contactEmail,
      fields.phone,
      fields.notes,
      fields.active ? 1 : 0,
      organizationId,
      vendorId,
    ]
  );

  await logAudit({
    organizationId,
    entityType: "VENDOR",
    entityId: vendorId,
    action: "UPDATED",
    summary: "Vendor updated.",
    details: {
      code: fields.code,
      active: fields.active,
    },
    userId,
    ipAddress,
  });
}

async function deleteVendor({ organizationId, vendorId, userId, ipAddress }) {
  await requireOrgScopedEntity(organizationId, "vendor", vendorId, ["id", "name"], "Vendor");

  const [[partUsage]] = await pool.query(
    `SELECT id
     FROM parts_catalog
     WHERE organization_id = ? AND vendor_id = ?
     LIMIT 1`,
    [organizationId, vendorId]
  );

  if (partUsage) {
    throw new ConflictError("This vendor is still linked to parts and cannot be deleted.");
  }

  const [[poUsage]] = await pool.query(
    `SELECT id
     FROM purchase_orders
     WHERE organization_id = ? AND vendor_id = ?
     LIMIT 1`,
    [organizationId, vendorId]
  );

  if (poUsage) {
    throw new ConflictError(
      "This vendor is still linked to purchase orders and cannot be deleted."
    );
  }

  await pool.query(
    `DELETE FROM vendors
     WHERE organization_id = ? AND id = ?
     LIMIT 1`,
    [organizationId, vendorId]
  );

  await logAudit({
    organizationId,
    entityType: "VENDOR",
    entityId: vendorId,
    action: "DELETED",
    summary: "Vendor deleted.",
    userId,
    ipAddress,
  });
}

async function listParts(
  organizationId,
  { q = "", lowStock = "", active = "" } = {}
) {
  const filters = ["p.organization_id = ?"];
  const params = [organizationId];

  if (q) {
    const like = `%${escapeLike(q)}%`;
    filters.push(`(
      p.sku LIKE ? ESCAPE '\\'
      OR p.part_name LIKE ? ESCAPE '\\'
      OR p.manufacturer LIKE ? ESCAPE '\\'
      OR p.storage_location LIKE ? ESCAPE '\\'
    )`);
    params.push(like, like, like, like);
  }

  if (active === "1" || active === "0") {
    filters.push("p.active = ?");
    params.push(Number(active));
  }

  if (lowStock === "1") {
    filters.push("p.quantity_on_hand <= p.reorder_point");
  }

  const [rows] = await pool.query(
    `SELECT
        p.*,
        v.name AS vendor_name
     FROM parts_catalog p
     LEFT JOIN vendors v
       ON v.id = p.vendor_id
      AND v.organization_id = p.organization_id
     WHERE ${filters.join(" AND ")}
     ORDER BY (p.quantity_on_hand <= p.reorder_point) DESC, p.part_name, p.sku`,
    params
  );

  return rows;
}

async function getPartDetail(organizationId, partId) {
  const [[part]] = await pool.query(
    `SELECT
        p.*,
        v.name AS vendor_name,
        v.code AS vendor_code
     FROM parts_catalog p
     LEFT JOIN vendors v
       ON v.id = p.vendor_id
      AND v.organization_id = p.organization_id
     WHERE p.organization_id = ? AND p.id = ?
     LIMIT 1`,
    [organizationId, partId]
  );

  if (!part) {
    throw new NotFoundError("Part not found.");
  }

  const [transactions] = await pool.query(
    `SELECT
        it.*,
        u.name AS performed_by_name
     FROM inventory_transactions it
     LEFT JOIN users u
       ON u.id = it.performed_by_user_id
      AND u.organization_id = it.organization_id
     WHERE it.organization_id = ? AND it.part_id = ?
     ORDER BY it.created_at DESC
     LIMIT 50`,
    [organizationId, part.id]
  );

  const [ticketUsage] = await pool.query(
    `SELECT id, ticket_id, qty, unit_cost, created_at
     FROM ticket_parts
     WHERE organization_id = ? AND part_id = ?
     ORDER BY created_at DESC
     LIMIT 25`,
    [organizationId, part.id]
  );

  const audit = await listAuditForEntity({
    organizationId,
    entityType: "PART",
    entityId: part.id,
  });

  return {
    part,
    transactions,
    ticketUsage,
    audit,
  };
}

async function createPart({ organizationId, userId, body, ipAddress }) {
  const fields = mapPartInput(body);
  await ensureUniqueSku(organizationId, fields.sku);

  if (fields.vendorId) {
    await requireOrgScopedEntity(organizationId, "vendor", fields.vendorId, ["id"], "Vendor");
  }

  const [result] = await pool.query(
    `INSERT INTO parts_catalog (
      organization_id,
      vendor_id,
      sku,
      part_name,
      manufacturer,
      quantity_on_hand,
      reorder_point,
      unit_cost,
      storage_location,
      notes,
      active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      organizationId,
      fields.vendorId,
      fields.sku,
      fields.partName,
      fields.manufacturer,
      fields.quantityOnHand,
      fields.reorderPoint,
      fields.unitCost,
      fields.storageLocation,
      fields.notes,
      fields.active ? 1 : 0,
    ]
  );

  await logAudit({
    organizationId,
    entityType: "PART",
    entityId: result.insertId,
    action: "CREATED",
    summary: "Part created.",
    details: {
      sku: fields.sku,
      quantityOnHand: fields.quantityOnHand,
      reorderPoint: fields.reorderPoint,
    },
    userId,
    ipAddress,
  });

  return result.insertId;
}

async function updatePart({ organizationId, partId, userId, body, ipAddress }) {
  await requireOrgScopedEntity(organizationId, "part", partId, ["id"], "Part");
  const fields = mapPartInput(body);
  await ensureUniqueSku(organizationId, fields.sku, partId);

  if (fields.vendorId) {
    await requireOrgScopedEntity(organizationId, "vendor", fields.vendorId, ["id"], "Vendor");
  }

  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();
    const currentPart = await lockPart(conn, organizationId, partId);

    await conn.query(
      `UPDATE parts_catalog
       SET vendor_id = ?,
           sku = ?,
           part_name = ?,
           manufacturer = ?,
           quantity_on_hand = ?,
           reorder_point = ?,
           unit_cost = ?,
           storage_location = ?,
           notes = ?,
           active = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = ? AND id = ?
       LIMIT 1`,
      [
        fields.vendorId,
        fields.sku,
        fields.partName,
        fields.manufacturer,
        fields.quantityOnHand,
        fields.reorderPoint,
        fields.unitCost,
        fields.storageLocation,
        fields.notes,
        fields.active ? 1 : 0,
        organizationId,
        partId,
      ]
    );

    const quantityDelta = Number(fields.quantityOnHand) - Number(currentPart.quantity_on_hand);
    if (quantityDelta !== 0) {
      await insertInventoryTransaction(conn, {
        organizationId,
        partId,
        transactionType: "ADJUSTMENT",
        quantityChange: quantityDelta,
        unitCost: fields.unitCost,
        notes: "Quantity adjusted while editing part details.",
        referenceType: "PART_EDIT",
        referenceId: partId,
        performedByUserId: userId,
      });
    }

    await logAudit(
      {
        organizationId,
        entityType: "PART",
        entityId: partId,
        action: "UPDATED",
        summary: "Part updated.",
        details: {
          sku: fields.sku,
          quantityOnHand: fields.quantityOnHand,
          reorderPoint: fields.reorderPoint,
        },
        userId,
        ipAddress,
      },
      conn
    );

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

async function insertInventoryTransaction(
  executor,
  {
    organizationId,
    partId,
    transactionType,
    quantityChange,
    unitCost = null,
    notes = null,
    referenceType = null,
    referenceId = null,
    performedByUserId = null,
    ticketId = null,
    purchaseOrderId = null,
  }
) {
  if (!INVENTORY_TRANSACTION_TYPE_VALUES.has(transactionType)) {
    throw new ValidationError("Inventory transaction type is invalid.");
  }

  await executor.query(
    `INSERT INTO inventory_transactions (
      organization_id,
      part_id,
      transaction_type,
      quantity_change,
      unit_cost,
      notes,
      reference_type,
      reference_id,
      performed_by_user_id,
      ticket_id,
      purchase_order_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      organizationId,
      partId,
      transactionType,
      quantityChange,
      unitCost,
      notes,
      referenceType,
      referenceId,
      performedByUserId,
      ticketId,
      purchaseOrderId,
    ]
  );
}

async function lockPart(executor, organizationId, partId) {
  const [[part]] = await executor.query(
    `SELECT *
     FROM parts_catalog
     WHERE organization_id = ? AND id = ?
     LIMIT 1
     FOR UPDATE`,
    [organizationId, partId]
  );

  if (!part) {
    throw new NotFoundError("Part not found.");
  }

  return part;
}

async function updatePartQuantity(executor, organizationId, partId, nextQuantity) {
  if (nextQuantity < 0) {
    throw new ValidationError("Inventory cannot go below zero.");
  }

  await executor.query(
    `UPDATE parts_catalog
     SET quantity_on_hand = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE organization_id = ? AND id = ?
     LIMIT 1`,
    [nextQuantity, organizationId, partId]
  );
}

async function receiveStock({
  organizationId,
  partId,
  quantity,
  unitCost,
  notes,
  userId,
  ipAddress,
}) {
  const qty = parseDecimal(quantity, "Receive quantity", { required: true, min: 0.01 });
  const cost = parseDecimal(unitCost, "Unit cost", { min: 0 });

  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();
    const part = await lockPart(conn, organizationId, partId);
    const nextQuantity = Number(part.quantity_on_hand) + qty;

    await updatePartQuantity(conn, organizationId, partId, nextQuantity);
    await insertInventoryTransaction(conn, {
      organizationId,
      partId,
      transactionType: "RECEIPT",
      quantityChange: qty,
      unitCost: cost,
      notes: normalizeOptionalString(notes),
      referenceType: "PART_RECEIPT",
      referenceId: partId,
      performedByUserId: userId,
    });

    await logAudit(
      {
        organizationId,
        entityType: "PART",
        entityId: partId,
        action: "RECEIVED",
        summary: "Stock received.",
        details: {
          quantity: qty,
          nextQuantity,
        },
        userId,
        ipAddress,
      },
      conn
    );

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

async function adjustInventory({
  organizationId,
  partId,
  quantityChange,
  notes,
  userId,
  ipAddress,
}) {
  const delta = parseDecimal(quantityChange, "Adjustment quantity", {
    required: true,
  });

  if (delta === 0) {
    throw new ValidationError("Adjustment quantity cannot be zero.");
  }

  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();
    const part = await lockPart(conn, organizationId, partId);
    const nextQuantity = Number(part.quantity_on_hand) + delta;

    await updatePartQuantity(conn, organizationId, partId, nextQuantity);
    await insertInventoryTransaction(conn, {
      organizationId,
      partId,
      transactionType: "ADJUSTMENT",
      quantityChange: delta,
      unitCost: part.unit_cost,
      notes: normalizeOptionalString(notes),
      referenceType: "PART_ADJUSTMENT",
      referenceId: partId,
      performedByUserId: userId,
    });

    await logAudit(
      {
        organizationId,
        entityType: "PART",
        entityId: partId,
        action: "ADJUSTED",
        summary: "Inventory adjusted.",
        details: {
          quantityChange: delta,
          nextQuantity,
        },
        userId,
        ipAddress,
      },
      conn
    );

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

async function usePartOnTicket({
  organizationId,
  ticketId,
  partId,
  quantity,
  userId,
  notes,
  ipAddress,
}) {
  const qty = parseDecimal(quantity, "Usage quantity", { required: true, min: 0.01 });

  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();
    await ensureTicketAccessible(organizationId, ticketId);
    const part = await lockPart(conn, organizationId, partId);

    if (Number(part.quantity_on_hand) < qty) {
      throw new ValidationError("Not enough quantity on hand for that part.");
    }

    const [[vendor]] = part.vendor_id
      ? await conn.query(
          `SELECT name
           FROM vendors
           WHERE organization_id = ? AND id = ?
           LIMIT 1`,
          [organizationId, part.vendor_id]
        )
      : [[null]];

    const nextQuantity = Number(part.quantity_on_hand) - qty;
    await updatePartQuantity(conn, organizationId, partId, nextQuantity);

    await conn.query(
      `INSERT INTO ticket_parts (
        organization_id,
        ticket_id,
        user_id,
        part_id,
        part_name,
        qty,
        unit_cost,
        vendor
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        organizationId,
        ticketId,
        userId,
        part.id,
        part.part_name,
        qty,
        part.unit_cost,
        vendor?.name || null,
      ]
    );

    await insertInventoryTransaction(conn, {
      organizationId,
      partId,
      transactionType: "TICKET_USE",
      quantityChange: qty * -1,
      unitCost: part.unit_cost,
      notes: normalizeOptionalString(notes),
      referenceType: "TICKET",
      referenceId: ticketId,
      performedByUserId: userId,
      ticketId,
    });

    await addTicketActivity(
      {
        organizationId,
        ticketId,
        userId,
        action: "PART_USED",
        details: `${part.part_name} x${qty} deducted from inventory.`,
      },
      conn
    );

    await logAudit(
      {
        organizationId,
        entityType: "PART",
        entityId: partId,
        action: "USED_ON_TICKET",
        summary: "Part deducted to ticket.",
        details: {
          ticketId,
          quantity: qty,
          nextQuantity,
        },
        userId,
        ipAddress,
      },
      conn
    );

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

async function listPurchaseOrders(organizationId, { q = "", status = "" } = {}) {
  const filters = ["po.organization_id = ?"];
  const params = [organizationId];

  if (q) {
    const like = `%${escapeLike(q)}%`;
    filters.push(`(
      po.po_number LIKE ? ESCAPE '\\'
      OR v.name LIKE ? ESCAPE '\\'
    )`);
    params.push(like, like);
  }

  if (status && PURCHASE_ORDER_STATUS_VALUES.has(String(status).toUpperCase())) {
    filters.push("po.status = ?");
    params.push(String(status).toUpperCase());
  }

  const [rows] = await pool.query(
    `SELECT
        po.*,
        v.name AS vendor_name,
        COUNT(poi.id) AS item_count
     FROM purchase_orders po
     LEFT JOIN vendors v
       ON v.id = po.vendor_id
      AND v.organization_id = po.organization_id
     LEFT JOIN purchase_order_items poi
       ON poi.purchase_order_id = po.id
      AND poi.organization_id = po.organization_id
     WHERE ${filters.join(" AND ")}
     GROUP BY po.id
     ORDER BY po.created_at DESC`,
    params
  );

  return rows;
}

async function getPurchaseOrderDetail(organizationId, purchaseOrderId) {
  const [[purchaseOrder]] = await pool.query(
    `SELECT
        po.*,
        v.name AS vendor_name,
        v.code AS vendor_code
     FROM purchase_orders po
     LEFT JOIN vendors v
       ON v.id = po.vendor_id
      AND v.organization_id = po.organization_id
     WHERE po.organization_id = ? AND po.id = ?
     LIMIT 1`,
    [organizationId, purchaseOrderId]
  );

  if (!purchaseOrder) {
    throw new NotFoundError("Purchase order not found.");
  }

  const [items] = await pool.query(
    `SELECT
        poi.*,
        p.sku,
        p.part_name
     FROM purchase_order_items poi
     JOIN parts_catalog p
       ON p.id = poi.part_id
      AND p.organization_id = poi.organization_id
     WHERE poi.organization_id = ? AND poi.purchase_order_id = ?
     ORDER BY p.part_name, p.sku`,
    [organizationId, purchaseOrder.id]
  );

  const audit = await listAuditForEntity({
    organizationId,
    entityType: "PURCHASE_ORDER",
    entityId: purchaseOrder.id,
  });

  return {
    purchaseOrder,
    items,
    audit,
  };
}

async function createPurchaseOrder({ organizationId, userId, body, ipAddress }) {
  const fields = mapPurchaseOrderInput(body);
  await ensureUniquePoNumber(organizationId, fields.poNumber);

  if (fields.vendorId) {
    await requireOrgScopedEntity(organizationId, "vendor", fields.vendorId, ["id"], "Vendor");
  }

  const [result] = await pool.query(
    `INSERT INTO purchase_orders (
      organization_id,
      vendor_id,
      created_by_user_id,
      po_number,
      status,
      notes,
      ordered_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      organizationId,
      fields.vendorId,
      userId,
      fields.poNumber,
      fields.status,
      fields.notes,
      fields.status === "ORDERED"
        ? new Date().toISOString().slice(0, 19).replace("T", " ")
        : null,
    ]
  );

  await logAudit({
    organizationId,
    entityType: "PURCHASE_ORDER",
    entityId: result.insertId,
    action: "CREATED",
    summary: "Purchase order created.",
    details: {
      poNumber: fields.poNumber,
      status: fields.status,
      vendorId: fields.vendorId,
    },
    userId,
    ipAddress,
  });

  return result.insertId;
}

async function updatePurchaseOrder({
  organizationId,
  purchaseOrderId,
  userId,
  body,
  ipAddress,
}) {
  const purchaseOrder = await requireOrgScopedEntity(
    organizationId,
    "purchaseOrder",
    purchaseOrderId,
    ["id", "status"],
    "Purchase order"
  );
  const fields = mapPurchaseOrderInput(body);
  await ensureUniquePoNumber(organizationId, fields.poNumber, purchaseOrderId);

  if (fields.status === "RECEIVED" && purchaseOrder.status !== "RECEIVED") {
    throw new ValidationError("Use the receive action to mark a purchase order as received.");
  }

  if (fields.vendorId) {
    await requireOrgScopedEntity(organizationId, "vendor", fields.vendorId, ["id"], "Vendor");
  }

  await pool.query(
    `UPDATE purchase_orders
     SET vendor_id = ?,
         po_number = ?,
         status = ?,
         notes = ?,
         ordered_at = CASE
           WHEN ? = 'ORDERED' AND ordered_at IS NULL THEN CURRENT_TIMESTAMP
           ELSE ordered_at
         END,
         updated_at = CURRENT_TIMESTAMP
     WHERE organization_id = ? AND id = ?
     LIMIT 1`,
    [
      fields.vendorId,
      fields.poNumber,
      fields.status,
      fields.notes,
      fields.status,
      organizationId,
      purchaseOrderId,
    ]
  );

  await logAudit({
    organizationId,
    entityType: "PURCHASE_ORDER",
    entityId: purchaseOrderId,
    action: "UPDATED",
    summary: "Purchase order updated.",
    details: {
      poNumber: fields.poNumber,
      status: fields.status,
      vendorId: fields.vendorId,
    },
    userId,
    ipAddress,
  });
}

async function addPurchaseOrderItem({
  organizationId,
  purchaseOrderId,
  userId,
  body,
  ipAddress,
}) {
  const fields = mapPurchaseOrderItemInput(body);

  if (!fields.partId) {
    throw new ValidationError("Part is required.");
  }

  const purchaseOrder = await requireOrgScopedEntity(
    organizationId,
    "purchaseOrder",
    purchaseOrderId,
    ["id", "status"],
    "Purchase order"
  );

  if (purchaseOrder.status === "RECEIVED" || purchaseOrder.status === "CANCELED") {
    throw new ValidationError("Items cannot be added to a closed purchase order.");
  }

  const part = await requireOrgScopedEntity(
    organizationId,
    "part",
    fields.partId,
    ["id", "sku", "part_name"],
    "Part"
  );

  await pool.query(
    `INSERT INTO purchase_order_items (
      organization_id,
      purchase_order_id,
      part_id,
      quantity_ordered,
      unit_cost
    ) VALUES (?, ?, ?, ?, ?)`,
    [
      organizationId,
      purchaseOrderId,
      part.id,
      fields.quantityOrdered,
      fields.unitCost,
    ]
  );

  await logAudit({
    organizationId,
    entityType: "PURCHASE_ORDER",
    entityId: purchaseOrderId,
    action: "ITEM_ADDED",
    summary: "Purchase order item added.",
    details: {
      partId: part.id,
      sku: part.sku,
      quantityOrdered: fields.quantityOrdered,
    },
    userId,
    ipAddress,
  });
}

async function receivePurchaseOrder({
  organizationId,
  purchaseOrderId,
  userId,
  ipAddress,
}) {
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [[purchaseOrder]] = await conn.query(
      `SELECT *
       FROM purchase_orders
       WHERE organization_id = ? AND id = ?
       LIMIT 1
       FOR UPDATE`,
      [organizationId, purchaseOrderId]
    );

    if (!purchaseOrder) {
      throw new NotFoundError("Purchase order not found.");
    }

    if (purchaseOrder.status === "RECEIVED") {
      throw new ValidationError("This purchase order has already been received.");
    }

    if (purchaseOrder.status === "CANCELED") {
      throw new ValidationError("Canceled purchase orders cannot be received.");
    }

    const [items] = await conn.query(
      `SELECT *
       FROM purchase_order_items
       WHERE organization_id = ? AND purchase_order_id = ?
       ORDER BY id`,
      [organizationId, purchaseOrderId]
    );

    if (!items.length) {
      throw new ValidationError("Add at least one item before receiving this purchase order.");
    }

    for (const item of items) {
      const remaining = Number(item.quantity_ordered) - Number(item.quantity_received);
      if (remaining <= 0) continue;

      const part = await lockPart(conn, organizationId, item.part_id);
      const nextQuantity = Number(part.quantity_on_hand) + remaining;

      await updatePartQuantity(conn, organizationId, part.id, nextQuantity);
      await conn.query(
        `UPDATE purchase_order_items
         SET quantity_received = quantity_ordered
         WHERE organization_id = ? AND id = ?
         LIMIT 1`,
        [organizationId, item.id]
      );

      await insertInventoryTransaction(conn, {
        organizationId,
        partId: part.id,
        transactionType: "PURCHASE_ORDER_RECEIPT",
        quantityChange: remaining,
        unitCost: item.unit_cost,
        referenceType: "PURCHASE_ORDER",
        referenceId: purchaseOrderId,
        performedByUserId: userId,
        purchaseOrderId,
      });
    }

    await conn.query(
      `UPDATE purchase_orders
       SET status = 'RECEIVED',
           ordered_at = COALESCE(ordered_at, CURRENT_TIMESTAMP),
           received_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = ? AND id = ?
       LIMIT 1`,
      [organizationId, purchaseOrderId]
    );

    await logAudit(
      {
        organizationId,
        entityType: "PURCHASE_ORDER",
        entityId: purchaseOrderId,
        action: "RECEIVED",
        summary: "Purchase order received.",
        userId,
        ipAddress,
      },
      conn
    );

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

module.exports = {
  listVendors,
  getVendorDetail,
  createVendor,
  updateVendor,
  deleteVendor,
  listParts,
  getPartDetail,
  createPart,
  updatePart,
  receiveStock,
  adjustInventory,
  usePartOnTicket,
  listPurchaseOrders,
  getPurchaseOrderDetail,
  createPurchaseOrder,
  updatePurchaseOrder,
  addPurchaseOrderItem,
  receivePurchaseOrder,
};
