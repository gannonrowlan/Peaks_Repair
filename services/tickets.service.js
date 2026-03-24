const pool = require("../db/pool");
const {
  PRIORITY_VALUES,
  DEPARTMENT_VALUES,
} = require("./constants");
const {
  ensureEnum,
  normalizeOptionalString,
  normalizeRequiredString,
  parseDateOnly,
  parseNullablePositiveInt,
} = require("./input-utils");
const { ValidationError } = require("../utils/errors");
const { requireOrgScopedEntity } = require("./org-access.service");
const { logAudit } = require("./audit.service");

function getExecutor(executor) {
  return executor || pool;
}

async function assertUserInOrg(organizationId, userId) {
  if (!userId) return null;

  return requireOrgScopedEntity(
    organizationId,
    "user",
    userId,
    ["id", "name", "role"],
    "User"
  );
}

async function addTicketActivity(
  {
    organizationId,
    ticketId,
    userId,
    action,
    details = null,
  },
  executor = pool
) {
  await executor.query(
    `INSERT INTO ticket_activity (organization_id, ticket_id, user_id, action, details)
     VALUES (?, ?, ?, ?, ?)`,
    [organizationId, ticketId, userId, action, details]
  );
}

async function validateTicketRelations(
  organizationId,
  {
    reportedByUserId,
    assignedToUserId,
    assetId,
    locationId,
    workRequestId,
    pmPlanId,
  }
) {
  const relations = {};

  if (reportedByUserId) {
    relations.reportedByUser = await assertUserInOrg(organizationId, reportedByUserId);
  }

  if (assignedToUserId) {
    relations.assignedToUser = await assertUserInOrg(organizationId, assignedToUserId);
  }

  if (assetId) {
    relations.asset = await requireOrgScopedEntity(
      organizationId,
      "asset",
      assetId,
      ["id", "equipment_name", "serial_number", "department", "current_location_id"],
      "Asset"
    );
  }

  if (locationId) {
    relations.location = await requireOrgScopedEntity(
      organizationId,
      "location",
      locationId,
      ["id", "name"],
      "Location"
    );
  }

  if (workRequestId) {
    relations.workRequest = await requireOrgScopedEntity(
      organizationId,
      "workRequest",
      workRequestId,
      ["id", "status", "title"],
      "Work request"
    );
  }

  if (pmPlanId) {
    relations.pmPlan = await requireOrgScopedEntity(
      organizationId,
      "pmPlan",
      pmPlanId,
      ["id", "plan_name", "asset_id"],
      "PM plan"
    );
  }

  return relations;
}

function deriveTicketFields(data, relations) {
  const equipmentName = normalizeRequiredString(
    data.equipmentName || relations.asset?.equipment_name,
    "Equipment name",
    255,
    2
  );

  return {
    equipmentName,
    serialNumber:
      normalizeOptionalString(
        data.serialNumber || relations.asset?.serial_number,
        120
      ) || null,
    sourceEvent: normalizeOptionalString(data.sourceEvent, 255),
    issueFoundDate: parseDateOnly(data.issueFoundDate, "Issue found date"),
    repairReason: normalizeOptionalString(data.repairReason),
    troubleshootingDone: normalizeOptionalString(data.troubleshootingDone),
    description: normalizeOptionalString(data.description),
    priority: ensureEnum(
      data.priority || "MEDIUM",
      PRIORITY_VALUES,
      "Priority",
      "MEDIUM"
    ),
    department: ensureEnum(
      data.department || relations.asset?.department || "GIG_ESSENTIALS_POWER",
      DEPARTMENT_VALUES,
      "Department",
      "GIG_ESSENTIALS_POWER"
    ),
  };
}

async function createTicket(
  {
    organizationId,
    createdByUserId,
    data,
    executor = null,
    logIpAddress = null,
  }
) {
  const db = getExecutor(executor);
  const reportedByUserId =
    parseNullablePositiveInt(data.reportedByUserId, "Reported by user") ||
    createdByUserId;
  const assignedToUserId = parseNullablePositiveInt(
    data.assignedToUserId,
    "Assigned user"
  );
  const assetId = parseNullablePositiveInt(data.assetId, "Asset");
  const locationId = parseNullablePositiveInt(data.locationId, "Location");
  const workRequestId = parseNullablePositiveInt(data.workRequestId, "Work request");
  const pmPlanId = parseNullablePositiveInt(data.pmPlanId, "PM plan");

  const relations = await validateTicketRelations(organizationId, {
    reportedByUserId,
    assignedToUserId,
    assetId,
    locationId,
    workRequestId,
    pmPlanId,
  });

  const fields = deriveTicketFields(data, relations);

  const [result] = await db.query(
    `INSERT INTO tickets (
      organization_id,
      created_by_user_id,
      reported_by_user_id,
      assigned_to_user_id,
      asset_id,
      location_id,
      work_request_id,
      pm_plan_id,
      equipment_name,
      serial_number,
      source_event,
      issue_found_date,
      description,
      repair_reason,
      troubleshooting_done,
      priority,
      department,
      status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN')`,
    [
      organizationId,
      createdByUserId,
      reportedByUserId,
      assignedToUserId,
      assetId,
      locationId,
      workRequestId,
      pmPlanId,
      fields.equipmentName,
      fields.serialNumber,
      fields.sourceEvent,
      fields.issueFoundDate,
      fields.description,
      fields.repairReason,
      fields.troubleshootingDone,
      fields.priority,
      fields.department,
    ]
  );

  await addTicketActivity(
    {
      organizationId,
      ticketId: result.insertId,
      userId: createdByUserId,
      action: "CREATED",
      details: `Ticket created. Reported by user_id=${reportedByUserId}.`,
    },
    db
  );

  await logAudit(
    {
      organizationId,
      entityType: "TICKET",
      entityId: result.insertId,
      action: "CREATED",
      summary: "Ticket created.",
      details: {
        assetId,
        locationId,
        workRequestId,
        pmPlanId,
        priority: fields.priority,
        department: fields.department,
      },
      userId: createdByUserId,
      ipAddress: logIpAddress,
    },
    db
  );

  return {
    id: result.insertId,
    fields,
    relations,
  };
}

async function ensureTicketAccessible(organizationId, ticketId) {
  return requireOrgScopedEntity(
    organizationId,
    "ticket",
    ticketId,
    ["id", "asset_id", "location_id", "status", "equipment_name"],
    "Ticket"
  );
}

module.exports = {
  addTicketActivity,
  createTicket,
  assertUserInOrg,
  validateTicketRelations,
  ensureTicketAccessible,
};
