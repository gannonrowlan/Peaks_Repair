const pool = require("../db/pool");
const {
  PRIORITY_VALUES,
  WORK_REQUEST_SOURCE_VALUES,
  WORK_REQUEST_STATUS_VALUES,
} = require("./constants");
const { logAudit, listAuditForEntity } = require("./audit.service");
const {
  ensureEnum,
  escapeLike,
  normalizeEmail,
  normalizeOptionalString,
  normalizeRequiredString,
  parseNullablePositiveInt,
} = require("./input-utils");
const { createTicket } = require("./tickets.service");
const { requireOrgScopedEntity } = require("./org-access.service");
const { NotFoundError, ValidationError } = require("../utils/errors");

function mapWorkRequestInput(body, defaultSource = "MANUAL") {
  return {
    submittedByName: normalizeRequiredString(
      body.submitted_by_name,
      "Submitted by name",
      160,
      2
    ),
    submittedByEmail: normalizeEmail(body.submitted_by_email),
    source: ensureEnum(
      body.source || defaultSource,
      WORK_REQUEST_SOURCE_VALUES,
      "Source",
      defaultSource
    ),
    title: normalizeRequiredString(body.title, "Title", 180, 3),
    description: normalizeRequiredString(body.description, "Description", null, 10),
    locationId: parseNullablePositiveInt(body.location_id, "Location"),
    assetId: parseNullablePositiveInt(body.asset_id, "Asset"),
    priority: ensureEnum(
      body.priority || "MEDIUM",
      PRIORITY_VALUES,
      "Priority",
      "MEDIUM"
    ),
    adminNotes: normalizeOptionalString(body.admin_notes),
  };
}

async function listWorkRequests(
  organizationId,
  { q = "", status = "", source = "" } = {}
) {
  const filters = ["wr.organization_id = ?"];
  const params = [organizationId];

  if (q) {
    const like = `%${escapeLike(q)}%`;
    filters.push(`(
      wr.title LIKE ? ESCAPE '\\'
      OR wr.description LIKE ? ESCAPE '\\'
      OR wr.submitted_by_name LIKE ? ESCAPE '\\'
      OR wr.submitted_by_email LIKE ? ESCAPE '\\'
    )`);
    params.push(like, like, like, like);
  }

  if (status && WORK_REQUEST_STATUS_VALUES.has(String(status).toUpperCase())) {
    filters.push(`wr.status = ?`);
    params.push(String(status).toUpperCase());
  }

  if (source && WORK_REQUEST_SOURCE_VALUES.has(String(source).toUpperCase())) {
    filters.push(`wr.source = ?`);
    params.push(String(source).toUpperCase());
  }

  const [rows] = await pool.query(
    `SELECT
        wr.*,
        l.name AS location_name,
        a.asset_tag,
        a.equipment_name AS asset_name,
        t.status AS converted_ticket_status
     FROM work_requests wr
     LEFT JOIN locations l
       ON l.id = wr.location_id
      AND l.organization_id = wr.organization_id
     LEFT JOIN assets a
       ON a.id = wr.asset_id
      AND a.organization_id = wr.organization_id
     LEFT JOIN tickets t
       ON t.id = wr.converted_ticket_id
      AND t.organization_id = wr.organization_id
     WHERE ${filters.join(" AND ")}
     ORDER BY wr.created_at DESC
     LIMIT 200`,
    params
  );

  const [[counts]] = await pool.query(
    `SELECT
        SUM(CASE WHEN status = 'NEW' THEN 1 ELSE 0 END) AS new_count,
        SUM(CASE WHEN status = 'APPROVED' THEN 1 ELSE 0 END) AS approved_count,
        SUM(CASE WHEN status = 'DECLINED' THEN 1 ELSE 0 END) AS declined_count,
        SUM(CASE WHEN status = 'CONVERTED' THEN 1 ELSE 0 END) AS converted_count
     FROM work_requests
     WHERE organization_id = ?`,
    [organizationId]
  );

  return {
    rows,
    counts: {
      NEW: Number(counts?.new_count || 0),
      APPROVED: Number(counts?.approved_count || 0),
      DECLINED: Number(counts?.declined_count || 0),
      CONVERTED: Number(counts?.converted_count || 0),
    },
  };
}

async function getWorkRequestDetail(organizationId, workRequestId) {
  const [[workRequest]] = await pool.query(
    `SELECT
        wr.*,
        l.name AS location_name,
        a.asset_tag,
        a.equipment_name AS asset_name,
        t.status AS converted_ticket_status
     FROM work_requests wr
     LEFT JOIN locations l
       ON l.id = wr.location_id
      AND l.organization_id = wr.organization_id
     LEFT JOIN assets a
       ON a.id = wr.asset_id
      AND a.organization_id = wr.organization_id
     LEFT JOIN tickets t
       ON t.id = wr.converted_ticket_id
      AND t.organization_id = wr.organization_id
     WHERE wr.organization_id = ? AND wr.id = ?
     LIMIT 1`,
    [organizationId, workRequestId]
  );

  if (!workRequest) {
    throw new NotFoundError("Work request not found.");
  }

  const audit = await listAuditForEntity({
    organizationId,
    entityType: "WORK_REQUEST",
    entityId: workRequest.id,
  });

  return {
    workRequest,
    audit,
  };
}

async function validateWorkRequestRelations(organizationId, fields) {
  if (fields.locationId) {
    await requireOrgScopedEntity(
      organizationId,
      "location",
      fields.locationId,
      ["id"],
      "Location"
    );
  }

  if (fields.assetId) {
    await requireOrgScopedEntity(
      organizationId,
      "asset",
      fields.assetId,
      ["id", "current_location_id"],
      "Asset"
    );
  }
}

async function createWorkRequest({
  organizationId,
  userId = null,
  body,
  ipAddress,
  defaultSource = "MANUAL",
}) {
  const fields = mapWorkRequestInput(body, defaultSource);
  await validateWorkRequestRelations(organizationId, fields);

  const [result] = await pool.query(
    `INSERT INTO work_requests (
      organization_id,
      submitted_by_name,
      submitted_by_email,
      source,
      title,
      description,
      location_id,
      asset_id,
      priority,
      admin_notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      organizationId,
      fields.submittedByName,
      fields.submittedByEmail,
      fields.source,
      fields.title,
      fields.description,
      fields.locationId,
      fields.assetId,
      fields.priority,
      fields.adminNotes,
    ]
  );

  await logAudit({
    organizationId,
    entityType: "WORK_REQUEST",
    entityId: result.insertId,
    action: "CREATED",
    summary: "Work request submitted.",
    details: {
      source: fields.source,
      priority: fields.priority,
      locationId: fields.locationId,
      assetId: fields.assetId,
    },
    userId,
    ipAddress,
  });

  return result.insertId;
}

async function updateWorkRequestDecision({
  organizationId,
  workRequestId,
  userId,
  status,
  adminNotes,
  ipAddress,
}) {
  const normalizedStatus = ensureEnum(
    status,
    WORK_REQUEST_STATUS_VALUES,
    "Work request status"
  );

  if (!["APPROVED", "DECLINED"].includes(normalizedStatus)) {
    throw new ValidationError("Requests can only be approved or declined here.");
  }

  await requireOrgScopedEntity(
    organizationId,
    "workRequest",
    workRequestId,
    ["id", "status"],
    "Work request"
  );

  await pool.query(
    `UPDATE work_requests
     SET status = ?,
         admin_notes = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE organization_id = ? AND id = ?
     LIMIT 1`,
    [
      normalizedStatus,
      normalizeOptionalString(adminNotes),
      organizationId,
      workRequestId,
    ]
  );

  await logAudit({
    organizationId,
    entityType: "WORK_REQUEST",
    entityId: workRequestId,
    action: normalizedStatus,
    summary:
      normalizedStatus === "APPROVED"
        ? "Work request approved."
        : "Work request declined.",
    details: {
      adminNotes: normalizeOptionalString(adminNotes),
    },
    userId,
    ipAddress,
  });
}

async function convertWorkRequestToTicket({
  organizationId,
  workRequestId,
  userId,
  assignedToUserId = null,
  department = "GIG_ESSENTIALS_POWER",
  ipAddress,
}) {
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [[workRequest]] = await conn.query(
      `SELECT *
       FROM work_requests
       WHERE organization_id = ? AND id = ?
       LIMIT 1
       FOR UPDATE`,
      [organizationId, workRequestId]
    );

    if (!workRequest) {
      throw new NotFoundError("Work request not found.");
    }

    if (workRequest.status !== "APPROVED") {
      throw new ValidationError("Only approved requests can be converted.");
    }

    if (workRequest.converted_ticket_id) {
      throw new ValidationError("This request has already been converted.");
    }

    const ticket = await createTicket({
      organizationId,
      createdByUserId: userId,
      executor: conn,
      logIpAddress: ipAddress,
      data: {
        reportedByUserId: userId,
        assignedToUserId,
        assetId: workRequest.asset_id,
        locationId: workRequest.location_id,
        workRequestId: workRequest.id,
        equipmentName: workRequest.title,
        serialNumber: null,
        sourceEvent: `Work request #${workRequest.id}`,
        issueFoundDate: null,
        description: workRequest.description,
        repairReason: null,
        troubleshootingDone: null,
        priority: workRequest.priority,
        department,
      },
    });

    await conn.query(
      `UPDATE work_requests
       SET status = 'CONVERTED',
           converted_ticket_id = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = ? AND id = ?
       LIMIT 1`,
      [ticket.id, organizationId, workRequest.id]
    );

    await logAudit(
      {
        organizationId,
        entityType: "WORK_REQUEST",
        entityId: workRequest.id,
        action: "CONVERTED",
        summary: "Work request converted to ticket.",
        details: {
          ticketId: ticket.id,
        },
        userId,
        ipAddress,
      },
      conn
    );

    await conn.commit();

    return ticket.id;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

module.exports = {
  listWorkRequests,
  getWorkRequestDetail,
  createWorkRequest,
  updateWorkRequestDecision,
  convertWorkRequestToTicket,
};
