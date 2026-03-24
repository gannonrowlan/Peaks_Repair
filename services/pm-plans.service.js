const pool = require("../db/pool");
const {
  PM_FREQUENCY_TYPE_VALUES,
  PRIORITY_VALUES,
} = require("./constants");
const { logAudit, listAuditForEntity } = require("./audit.service");
const {
  ensureEnum,
  escapeLike,
  normalizeOptionalString,
  normalizeRequiredString,
  parseBoolean,
  parseDateTime,
  parseNullablePositiveInt,
  parseWholeNumber,
} = require("./input-utils");
const { createTicket } = require("./tickets.service");
const { requireOrgScopedEntity } = require("./org-access.service");
const { NotFoundError, ValidationError } = require("../utils/errors");

function mapPmPlanInput(body) {
  const frequencyType = ensureEnum(
    body.frequency_type || "MONTHLY",
    PM_FREQUENCY_TYPE_VALUES,
    "Frequency type",
    "MONTHLY"
  );

  return {
    planName: normalizeRequiredString(body.plan_name, "Plan name", 180, 3),
    frequencyType,
    frequencyInterval: parseWholeNumber(
      body.frequency_interval,
      "Frequency interval",
      { required: frequencyType !== "METER", min: 1 }
    ) || 1,
    nextDueAt:
      frequencyType === "METER"
        ? parseDateTime(body.next_due_at, "Next due at")
        : parseDateTime(body.next_due_at, "Next due at", { required: true }),
    active: parseBoolean(body.active),
    instructions: normalizeOptionalString(body.instructions),
    priority: ensureEnum(
      body.priority || "MEDIUM",
      PRIORITY_VALUES,
      "Priority",
      "MEDIUM"
    ),
    assignedToUserId: parseNullablePositiveInt(
      body.assigned_to_user_id,
      "Assigned user"
    ),
    assetId: parseNullablePositiveInt(body.asset_id, "Asset"),
    locationId: parseNullablePositiveInt(body.location_id, "Location"),
  };
}

function addMonths(date, months) {
  const copy = new Date(date.getTime());
  const dayOfMonth = copy.getUTCDate();
  copy.setUTCDate(1);
  copy.setUTCMonth(copy.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(copy.getUTCFullYear(), copy.getUTCMonth() + 1, 0)
  ).getUTCDate();
  copy.setUTCDate(Math.min(dayOfMonth, lastDay));
  return copy;
}

function toSqlDateTime(date) {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

function calculateNextDue({ frequencyType, frequencyInterval, anchorDate }) {
  const base = new Date(anchorDate);

  if (frequencyType === "DAILY") {
    base.setUTCDate(base.getUTCDate() + frequencyInterval);
    return toSqlDateTime(base);
  }

  if (frequencyType === "WEEKLY") {
    base.setUTCDate(base.getUTCDate() + 7 * frequencyInterval);
    return toSqlDateTime(base);
  }

  if (frequencyType === "MONTHLY") {
    return toSqlDateTime(addMonths(base, frequencyInterval));
  }

  return null;
}

async function validatePlanRelations(organizationId, fields) {
  if (!fields.assetId) {
    throw new ValidationError("Asset is required.");
  }

  await requireOrgScopedEntity(
    organizationId,
    "asset",
    fields.assetId,
    ["id", "equipment_name", "department"],
    "Asset"
  );

  if (fields.locationId) {
    await requireOrgScopedEntity(
      organizationId,
      "location",
      fields.locationId,
      ["id"],
      "Location"
    );
  }

  if (fields.assignedToUserId) {
    await requireOrgScopedEntity(
      organizationId,
      "user",
      fields.assignedToUserId,
      ["id"],
      "Assigned user"
    );
  }
}

async function listPmPlans(
  organizationId,
  { q = "", active = "" } = {}
) {
  const filters = ["pm.organization_id = ?"];
  const params = [organizationId];

  if (q) {
    const like = `%${escapeLike(q)}%`;
    filters.push(`(
      pm.plan_name LIKE ? ESCAPE '\\'
      OR pm.instructions LIKE ? ESCAPE '\\'
      OR a.asset_tag LIKE ? ESCAPE '\\'
      OR a.equipment_name LIKE ? ESCAPE '\\'
    )`);
    params.push(like, like, like, like);
  }

  if (active === "1" || active === "0") {
    filters.push(`pm.active = ?`);
    params.push(Number(active));
  }

  const [rows] = await pool.query(
    `SELECT
        pm.*,
        a.asset_tag,
        a.equipment_name AS asset_name,
        a.department AS asset_department,
        l.name AS location_name,
        u.name AS assigned_user_name
     FROM pm_plans pm
     JOIN assets a
       ON a.id = pm.asset_id
      AND a.organization_id = pm.organization_id
     LEFT JOIN locations l
       ON l.id = pm.location_id
      AND l.organization_id = pm.organization_id
     LEFT JOIN users u
       ON u.id = pm.assigned_to_user_id
      AND u.organization_id = pm.organization_id
     WHERE ${filters.join(" AND ")}
     ORDER BY pm.active DESC, pm.next_due_at IS NULL, pm.next_due_at ASC, pm.plan_name`,
    params
  );

  return rows;
}

async function getPmPlanDetail(organizationId, pmPlanId) {
  const [[plan]] = await pool.query(
    `SELECT
        pm.*,
        a.asset_tag,
        a.equipment_name AS asset_name,
        a.department AS asset_department,
        l.name AS location_name,
        u.name AS assigned_user_name
     FROM pm_plans pm
     JOIN assets a
       ON a.id = pm.asset_id
      AND a.organization_id = pm.organization_id
     LEFT JOIN locations l
       ON l.id = pm.location_id
      AND l.organization_id = pm.organization_id
     LEFT JOIN users u
       ON u.id = pm.assigned_to_user_id
      AND u.organization_id = pm.organization_id
     WHERE pm.organization_id = ? AND pm.id = ?
     LIMIT 1`,
    [organizationId, pmPlanId]
  );

  if (!plan) {
    throw new NotFoundError("PM plan not found.");
  }

  const [recentTickets] = await pool.query(
    `SELECT id, status, priority, updated_at
     FROM tickets
     WHERE organization_id = ? AND pm_plan_id = ?
     ORDER BY created_at DESC
     LIMIT 25`,
    [organizationId, plan.id]
  );

  const audit = await listAuditForEntity({
    organizationId,
    entityType: "PM_PLAN",
    entityId: plan.id,
  });

  return {
    plan,
    recentTickets,
    audit,
  };
}

async function createPmPlan({ organizationId, userId, body, ipAddress }) {
  const fields = mapPmPlanInput(body);
  await validatePlanRelations(organizationId, fields);

  const [result] = await pool.query(
    `INSERT INTO pm_plans (
      organization_id,
      plan_name,
      frequency_type,
      frequency_interval,
      next_due_at,
      active,
      instructions,
      priority,
      assigned_to_user_id,
      asset_id,
      location_id,
      created_by_user_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      organizationId,
      fields.planName,
      fields.frequencyType,
      fields.frequencyInterval,
      fields.nextDueAt,
      fields.active ? 1 : 0,
      fields.instructions,
      fields.priority,
      fields.assignedToUserId,
      fields.assetId,
      fields.locationId,
      userId,
    ]
  );

  await logAudit({
    organizationId,
    entityType: "PM_PLAN",
    entityId: result.insertId,
    action: "CREATED",
    summary: "PM plan created.",
    details: {
      frequencyType: fields.frequencyType,
      frequencyInterval: fields.frequencyInterval,
      assetId: fields.assetId,
      locationId: fields.locationId,
    },
    userId,
    ipAddress,
  });

  return result.insertId;
}

async function updatePmPlan({ organizationId, pmPlanId, userId, body, ipAddress }) {
  await requireOrgScopedEntity(organizationId, "pmPlan", pmPlanId, ["id"], "PM plan");
  const fields = mapPmPlanInput(body);
  await validatePlanRelations(organizationId, fields);

  await pool.query(
    `UPDATE pm_plans
     SET plan_name = ?,
         frequency_type = ?,
         frequency_interval = ?,
         next_due_at = ?,
         active = ?,
         instructions = ?,
         priority = ?,
         assigned_to_user_id = ?,
         asset_id = ?,
         location_id = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE organization_id = ? AND id = ?
     LIMIT 1`,
    [
      fields.planName,
      fields.frequencyType,
      fields.frequencyInterval,
      fields.nextDueAt,
      fields.active ? 1 : 0,
      fields.instructions,
      fields.priority,
      fields.assignedToUserId,
      fields.assetId,
      fields.locationId,
      organizationId,
      pmPlanId,
    ]
  );

  await logAudit({
    organizationId,
    entityType: "PM_PLAN",
    entityId: pmPlanId,
    action: "UPDATED",
    summary: "PM plan updated.",
    details: {
      frequencyType: fields.frequencyType,
      frequencyInterval: fields.frequencyInterval,
      assetId: fields.assetId,
      locationId: fields.locationId,
      active: fields.active,
    },
    userId,
    ipAddress,
  });
}

async function generatePmTicketNow({ organizationId, pmPlanId, userId, ipAddress }) {
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [[plan]] = await conn.query(
      `SELECT
          pm.*,
          a.asset_tag,
          a.equipment_name AS asset_name,
          a.department AS asset_department
       FROM pm_plans pm
       JOIN assets a
         ON a.id = pm.asset_id
        AND a.organization_id = pm.organization_id
       WHERE pm.organization_id = ? AND pm.id = ?
       LIMIT 1
       FOR UPDATE`,
      [organizationId, pmPlanId]
    );

    if (!plan) {
      throw new NotFoundError("PM plan not found.");
    }

    if (!plan.active) {
      throw new ValidationError("Inactive PM plans cannot generate work orders.");
    }

    const ticket = await createTicket({
      organizationId,
      createdByUserId: userId,
      executor: conn,
      logIpAddress: ipAddress,
      data: {
        reportedByUserId: userId,
        assignedToUserId: plan.assigned_to_user_id,
        assetId: plan.asset_id,
        locationId: plan.location_id,
        pmPlanId: plan.id,
        equipmentName: plan.asset_name || plan.plan_name,
        serialNumber: null,
        sourceEvent: `PM Plan: ${plan.plan_name}`,
        issueFoundDate: null,
        description: plan.instructions || `Generated from PM plan "${plan.plan_name}".`,
        repairReason: null,
        troubleshootingDone: null,
        priority: plan.priority,
        department: plan.asset_department || "GIG_ESSENTIALS_POWER",
      },
    });

    const nowSql = new Date().toISOString().slice(0, 19).replace("T", " ");
    const nextDueAt =
      plan.frequency_type === "METER"
        ? plan.next_due_at
        : calculateNextDue({
            frequencyType: plan.frequency_type,
            frequencyInterval: plan.frequency_interval,
            anchorDate: plan.next_due_at || nowSql,
          });

    await conn.query(
      `UPDATE pm_plans
       SET last_generated_at = ?,
           next_due_at = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = ? AND id = ?
       LIMIT 1`,
      [nowSql, nextDueAt, organizationId, plan.id]
    );

    await logAudit(
      {
        organizationId,
        entityType: "PM_PLAN",
        entityId: plan.id,
        action: "GENERATED",
        summary: "PM ticket generated.",
        details: {
          ticketId: ticket.id,
          nextDueAt,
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
  listPmPlans,
  getPmPlanDetail,
  createPmPlan,
  updatePmPlan,
  generatePmTicketNow,
  calculateNextDue,
};
