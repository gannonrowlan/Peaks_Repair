const pool = require("../db/pool");
const path = require("path");
const fs = require("fs");
const { AppError } = require("../utils/errors");
const {
  createTicket,
  addTicketActivity,
  assertUserInOrg: assertUserInOrgService,
} = require("../services/tickets.service");
const {
  listAssetOptions,
  listLocationOptions,
  listPartOptions,
  requireOrgScopedEntity,
} = require("../services/org-access.service");

function orgId(req) {
  return req.session.user.organization_id;
}

function normalizeTicketId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function safeTicketsReturnTo(raw, fallback = "/tickets") {
  const value = String(raw || "");
  if (!value.startsWith("/tickets")) return fallback;
  if (value.startsWith("//")) return fallback;
  return value;
}

function safeDownloadName(name) {
  return String(name || "attachment").replace(/[\r\n"]/g, "_");
}

async function removeFileIfPresent(filePath) {
  try {
    await fs.promises.access(filePath, fs.constants.F_OK);
    await fs.promises.unlink(filePath);
    return true;
  } catch (_) {
    return false;
  }
}

exports.bulkDeleteTickets = async (req, res) => {
  const organization_id = orgId(req);

  // Extra safety even if route middleware changes
  if (req.session?.user?.role !== "OWNER") return res.status(403).send("Forbidden");

  const confirm = String(req.body.confirm || "").trim().toUpperCase();
  if (confirm !== "DELETE") {
    return res.status(400).send('Confirmation required. Type "DELETE" to bulk delete.');
  }

  const returnTo = safeTicketsReturnTo(req.body.returnTo, "/tickets");

  // ids comes as "1,2,3" from the hidden input
  const raw = String(req.body.ids || "");
  const ids = [...new Set(raw.split(/[\s,]+/))]
    .map((v) => Number(v))
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 200);

  if (ids.length === 0) {
    return res.status(400).send("No tickets selected.");
  }

  // Pull attachments first so we can delete files after commit
  const placeholders = ids.map(() => "?").join(",");
  const [attachments] = await pool.query(
    `SELECT stored_name
     FROM ticket_attachments
     WHERE organization_id = ? AND ticket_id IN (${placeholders})`,
    [organization_id, ...ids]
  );

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    await conn.query(
      `DELETE FROM ticket_notes
       WHERE organization_id = ? AND ticket_id IN (${placeholders})`,
      [organization_id, ...ids]
    );
    await conn.query(
      `DELETE FROM ticket_parts
       WHERE organization_id = ? AND ticket_id IN (${placeholders})`,
      [organization_id, ...ids]
    );
    await conn.query(
      `DELETE FROM ticket_activity
       WHERE organization_id = ? AND ticket_id IN (${placeholders})`,
      [organization_id, ...ids]
    );
    await conn.query(
      `DELETE FROM ticket_attachments
       WHERE organization_id = ? AND ticket_id IN (${placeholders})`,
      [organization_id, ...ids]
    );
    await conn.query(
      `DELETE FROM tickets
       WHERE organization_id = ? AND id IN (${placeholders})`,
      [organization_id, ...ids]
    );

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  // Best-effort file cleanup
  const uploadsDir = path.join(__dirname, "..", process.env.UPLOAD_DIR || "uploads");
  await Promise.allSettled(
    attachments.map((a) => removeFileIfPresent(path.join(uploadsDir, a.stored_name)))
  );

  return res.redirect(returnTo);
};


async function assertUserInOrg(organization_id, user_id) {
  try {
    const user = await assertUserInOrgService(organization_id, user_id);
    return !!user;
  } catch (_) {
    return false;
  }
}

async function logActivity({ organization_id, ticket_id, user_id, action, details }) {
  await addTicketActivity({
    organizationId: organization_id,
    ticketId: ticket_id,
    userId: user_id,
    action,
    details: details || null,
  });
}

exports.list = async (req, res) => {
  const organization_id = orgId(req);

  const {
    view, // active | done | not_repairable
    status,
    assigned,
    q,
    department,
    priority,
    date_from,
    date_to,
    sort,
    dir,
  } = req.query;

  const VIEW = new Set(["active", "done", "not_repairable"]);
  const currentView = VIEW.has(String(view || "")) ? String(view) : "active";

  const filters = [`t.organization_id = ?`];
  const params = [organization_id];

  // Allowed sets
  const ALLOWED_STATUS = new Set([
    "OPEN",
    "IN_PROGRESS",
    "WAITING_PARTS",
    "NOT_REPAIRABLE",
    "READY_TO_RETURN",
    "DONE",
  ]);
  const ALLOWED_PRIORITY = new Set(["LOW", "MEDIUM", "HIGH", "URGENT"]);
  const ALLOWED_DEPARTMENT = new Set([
    "AUDIO",
    "VIDEO",
    "LIGHTING",
    "BACKLINE",
    "GIG_ESSENTIALS_POWER",
  ]);

  // -------- View rules (the "tabs") --------
  if (currentView === "active") {
    // Hide not repairable always
    filters.push(`t.status <> 'NOT_REPAIRABLE'`);
    // Hide archived done
    filters.push(`NOT (t.status = 'DONE' AND IFNULL(t.archived_done,0) = 1)`);
    // NOTE: DONE but NOT archived still shows in Active (so you can confirm/archive it)
  }

  if (currentView === "done") {
    filters.push(`t.status = 'DONE'`);
    filters.push(`IFNULL(t.archived_done,0) = 1`);
  }

  if (currentView === "not_repairable") {
    filters.push(`t.status = 'NOT_REPAIRABLE'`);
  }

  // -------- Normal filters (only apply where it makes sense) --------
  // Status filter: only let it work on "active" (archives are already locked)
  if (currentView === "active" && status && ALLOWED_STATUS.has(status)) {
    filters.push(`t.status = ?`);
    params.push(status);
  }

  if (assigned) {
    const assignedId = Number(assigned);
    if (Number.isFinite(assignedId)) {
      filters.push(`t.assigned_to_user_id = ?`);
      params.push(assignedId);
    }
  }

  if (q) {
    filters.push(`(
      t.equipment_name LIKE ?
      OR t.serial_number LIKE ?
      OR t.source_event LIKE ?
    )`);
    const like = `%${q}%`;
    params.push(like, like, like);
  }

  if (department && ALLOWED_DEPARTMENT.has(department)) {
    filters.push(`t.department = ?`);
    params.push(department);
  }

  if (priority && ALLOWED_PRIORITY.has(priority)) {
    filters.push(`t.priority = ?`);
    params.push(priority);
  }

  const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
  if (date_from && isDate(date_from)) {
    filters.push(`t.updated_at >= ?`);
    params.push(`${date_from} 00:00:00`);
  }
  if (date_to && isDate(date_to)) {
    filters.push(`t.updated_at <= ?`);
    params.push(`${date_to} 23:59:59`);
  }

  const where = `WHERE ${filters.join(" AND ")}`;

  const SORT_MAP = {
    id: "t.id",
    equipment: "t.equipment_name",
    serial: "t.serial_number",
    department: "t.department",
    status: "t.status",
    priority: "t.priority",
    assigned: "u.name",
    updated: "t.updated_at",
  };

  const sortKey = SORT_MAP[sort] ? sort : "updated";
  const sortCol = SORT_MAP[sortKey];
  const sortDir = String(dir || "desc").toLowerCase() === "asc" ? "ASC" : "DESC";

  const [tickets] = await pool.query(
    `SELECT
        t.id,
        t.equipment_name,
        t.serial_number,
        t.department,
        t.status,
        t.priority,
        t.assigned_to_user_id,
        u.name AS assigned_name,
        t.updated_at,
        IFNULL(t.archived_done,0) AS archived_done
     FROM tickets t
     LEFT JOIN users u ON u.id = t.assigned_to_user_id AND u.organization_id = t.organization_id
     ${where}
     ORDER BY ${sortCol} ${sortDir}, t.id DESC
     LIMIT 200`,
    params
  );

  const [techs] = await pool.query(
    `SELECT id, name
     FROM users
     WHERE organization_id = ? AND is_active = 1
     ORDER BY name`,
    [organization_id]
  );

  // Counts for tabs (simple, org-wide)
  const [[counts]] = await pool.query(
    `SELECT
        SUM(CASE
          WHEN status <> 'NOT_REPAIRABLE' AND NOT (status='DONE' AND IFNULL(archived_done,0)=1)
          THEN 1 ELSE 0 END) AS active_count,
        SUM(CASE WHEN status='DONE' AND IFNULL(archived_done,0)=1 THEN 1 ELSE 0 END) AS done_count,
        SUM(CASE WHEN status='NOT_REPAIRABLE' THEN 1 ELSE 0 END) AS not_repairable_count
     FROM tickets
     WHERE organization_id = ?`,
    [organization_id]
  );

  res.render("tickets/list", {
    tickets,
    techs,
    view: currentView,
    counts: {
      active: Number(counts?.active_count || 0),
      done: Number(counts?.done_count || 0),
      not_repairable: Number(counts?.not_repairable_count || 0),
    },
    filters: {
      view: currentView,

      // keep your existing filter state
      status: (currentView === "active" && status && ALLOWED_STATUS.has(status)) ? status : "",
      assigned: assigned || "",
      q: q || "",

      department: department && ALLOWED_DEPARTMENT.has(department) ? department : "",
      priority: priority && ALLOWED_PRIORITY.has(priority) ? priority : "",
      date_from: isDate(date_from) ? date_from : "",
      date_to: isDate(date_to) ? date_to : "",

      sort: sortKey,
      dir: sortDir.toLowerCase(),
    },
  });
};

exports.getNew = async (req, res) => {
  const organization_id = orgId(req);
  const [techs, assets, locations] = await Promise.all([
    pool.query(
      `SELECT id, name FROM users WHERE organization_id = ? AND is_active = 1 ORDER BY name`,
      [organization_id]
    ).then(([rows]) => rows),
    listAssetOptions(organization_id),
    listLocationOptions(organization_id),
  ]);

  // Defaults so EJS never throws ReferenceError and your “Reported by” defaults to creator
  res.render("tickets/new", {
    techs,
    assets,
    locations,
    error: null,

    equipment_name: "",
    serial_number: "",
    source_event: "",
    issue_found_date: "",

    repair_reason: "",
    troubleshooting_done: "",
    description: "",

    priority: "MEDIUM",
    department: "GIG_ESSENTIALS_POWER",
    assigned_to_user_id: "",
    asset_id: "",
    location_id: "",

    reported_by_user_id: req.session.user.id, // default
  });
};


exports.postNew = async (req, res) => {
  const organization_id = orgId(req);
  const created_by_user_id = req.session.user.id;

  const {
    equipment_name,
    serial_number,
    source_event,
    issue_found_date,

    repair_reason,
    troubleshooting_done,
    description,

    priority,
    department,
    assigned_to_user_id,
    reported_by_user_id,
    asset_id,
    location_id,
  } = req.body;

  const dept = department || req.body.category || "GIG_ESSENTIALS_POWER";

  try {
    const ticket = await createTicket({
      organizationId: organization_id,
      createdByUserId: created_by_user_id,
      logIpAddress: req.ip || null,
      data: {
        equipmentName: equipment_name,
        serialNumber: serial_number,
        sourceEvent: source_event,
        issueFoundDate: issue_found_date,
        repairReason: repair_reason,
        troubleshootingDone: troubleshooting_done,
        description,
        priority: priority || "MEDIUM",
        department: dept,
        assignedToUserId: assigned_to_user_id,
        reportedByUserId: reported_by_user_id || created_by_user_id,
        assetId: asset_id,
        locationId: location_id,
      },
    });

    res.redirect(`/tickets/${ticket.id}`);
  } catch (error) {
    if (!(error instanceof AppError)) throw error;

    const [techs, assets, locations] = await Promise.all([
      pool.query(
        `SELECT id, name FROM users WHERE organization_id = ? AND is_active = 1 ORDER BY name`,
        [organization_id]
      ).then(([rows]) => rows),
      listAssetOptions(organization_id),
      listLocationOptions(organization_id),
    ]);

    return res.status(error.status || 400).render("tickets/new", {
      techs,
      assets,
      locations,
      error: error.message,
      equipment_name: equipment_name || "",
      serial_number: serial_number || "",
      source_event: source_event || "",
      issue_found_date: issue_found_date || "",
      repair_reason: repair_reason || "",
      troubleshooting_done: troubleshooting_done || "",
      description: description || "",
      priority: priority || "MEDIUM",
      department: dept,
      assigned_to_user_id: assigned_to_user_id || "",
      reported_by_user_id: reported_by_user_id || created_by_user_id,
      asset_id: asset_id || "",
      location_id: location_id || "",
    });
  }
};

exports.detail = async (req, res) => {
  const organization_id = orgId(req);
  const ticketId = normalizeTicketId(req.params.id);
  if (!ticketId) return res.status(400).send("Invalid ticket id");

  const [[ticket]] = await pool.query(
    `SELECT
        t.*,
        cu.name AS created_name,
        ru.name AS reported_name,
        au.name AS assigned_name,
        fos.name AS flex_out_of_service_by_name,
        fr.name  AS flex_removed_by_name,
        fret.name AS flex_returned_by_name,
        a.asset_tag,
        a.equipment_name AS linked_asset_name,
        l.name AS location_name,
        wr.title AS work_request_title,
        pm.plan_name AS pm_plan_name
     FROM tickets t
     JOIN users cu ON cu.id = t.created_by_user_id AND cu.organization_id = t.organization_id
     LEFT JOIN users ru ON ru.id = t.reported_by_user_id AND ru.organization_id = t.organization_id
     LEFT JOIN users au ON au.id = t.assigned_to_user_id AND au.organization_id = t.organization_id
     LEFT JOIN users fos ON fos.id = t.flex_out_of_service_by_user_id AND fos.organization_id = t.organization_id
     LEFT JOIN users fr ON fr.id = t.flex_removed_by_user_id AND fr.organization_id = t.organization_id
     LEFT JOIN users fret ON fret.id = t.flex_returned_by_user_id AND fret.organization_id = t.organization_id
     LEFT JOIN assets a ON a.id = t.asset_id AND a.organization_id = t.organization_id
     LEFT JOIN locations l ON l.id = t.location_id AND l.organization_id = t.organization_id
     LEFT JOIN work_requests wr ON wr.id = t.work_request_id AND wr.organization_id = t.organization_id
     LEFT JOIN pm_plans pm ON pm.id = t.pm_plan_id AND pm.organization_id = t.organization_id
     WHERE t.organization_id = ? AND t.id = ?
     LIMIT 1`,
    [organization_id, ticketId]
  );

  if (!ticket) return res.status(404).send("Ticket not found");

  const [techs, assets, locations, inventoryParts] = await Promise.all([
    pool.query(
      `SELECT id, name FROM users WHERE organization_id = ? AND is_active = 1 ORDER BY name`,
      [organization_id]
    ).then(([rows]) => rows),
    listAssetOptions(organization_id),
    listLocationOptions(organization_id),
    listPartOptions(organization_id),
  ]);

  const [notes] = await pool.query(
    `SELECT n.*, u.name AS user_name
     FROM ticket_notes n
     JOIN users u ON u.id = n.user_id
     WHERE n.organization_id = ? AND n.ticket_id = ?
     ORDER BY n.created_at DESC`,
    [organization_id, ticketId]
  );

  const [parts] = await pool.query(
    `SELECT
        tp.*,
        p.sku AS catalog_sku,
        p.part_name AS catalog_part_name
     FROM ticket_parts tp
     LEFT JOIN parts_catalog p
       ON p.id = tp.part_id
      AND p.organization_id = tp.organization_id
     WHERE tp.organization_id = ? AND tp.ticket_id = ?
     ORDER BY tp.created_at DESC`,
    [organization_id, ticketId]
  );

  const [attachments] = await pool.query(
    `SELECT *
     FROM ticket_attachments
     WHERE organization_id = ? AND ticket_id = ?
     ORDER BY created_at DESC`,
    [organization_id, ticketId]
  );

  const [activity] = await pool.query(
    `SELECT a.*, u.name AS user_name
     FROM ticket_activity a
     JOIN users u ON u.id = a.user_id
     WHERE a.organization_id = ? AND a.ticket_id = ?
     ORDER BY a.created_at DESC`,
    [organization_id, ticketId]
  );

  const uploadErrorCode = String(req.query?.uploadError || "");
  const uploadErrorMap = {
    file_too_large: `File too large. Max is ${Number(process.env.UPLOAD_MAX_MB || 20)}MB.`,
    invalid_type: "That file type isn’t allowed. Try PDF, images, or Office docs.",
    upload_failed: "Upload failed. Please try again.",
  };
  const uploadError = uploadErrorMap[uploadErrorCode] || null;
  const inventoryError = String(req.query?.error || "").trim() || null;

  res.render("tickets/detail", {
    ticket,
    techs,
    assets,
    locations,
    inventoryParts,
    notes,
    parts,
    attachments,
    activity,
    uploadError,
    inventoryError,
  });
};

exports.updateMeta = async (req, res) => {
  const organization_id = orgId(req);
  const ticketId = normalizeTicketId(req.params.id);
  const user_id = req.session.user.id;

  if (!ticketId) return res.status(400).send("Invalid ticket id");

  const ALLOWED_STATUS = new Set([
    "OPEN",
    "IN_PROGRESS",
    "WAITING_PARTS",
    "NOT_REPAIRABLE",
    "READY_TO_RETURN",
    "DONE",
  ]);
  const ALLOWED_PRIORITY = new Set(["LOW", "MEDIUM", "HIGH", "URGENT"]);
  const ALLOWED_DEPARTMENT = new Set([
    "AUDIO",
    "VIDEO",
    "LIGHTING",
    "BACKLINE",
    "GIG_ESSENTIALS_POWER",
  ]);

  const b = req.body;

  // Build partial update (only changes fields present in the form submission)
  const set = [];
  const params = [];
  const changed = [];

  const setStr = (col, v, trim = false) => {
    if (v === undefined) return;
    const val = trim ? String(v || "").trim() : (v || "");
    set.push(`${col} = ?`);
    params.push(val === "" ? null : val);
    changed.push(col);
  };

  const setDate = (col, v) => {
    if (v === undefined) return;
    set.push(`${col} = ?`);
    params.push(v === "" ? null : v);
    changed.push(col);
  };

  const setUserId = (col, v) => {
    if (v === undefined) return;
    if (v === "") {
      set.push(`${col} = ?`);
      params.push(null);
      changed.push(col);
      return;
    }
    const n = Number(v);
    if (!Number.isFinite(n)) return; // ignore bad input
    set.push(`${col} = ?`);
    params.push(n);
    changed.push(col);
  };

  const setEntityId = (col, v) => {
    if (v === undefined) return;
    if (v === "") {
      set.push(`${col} = ?`);
      params.push(null);
      changed.push(col);
      return;
    }
    const n = Number(v);
    if (!Number.isFinite(n)) return;
    set.push(`${col} = ?`);
    params.push(n);
    changed.push(col);
  };

  // Core
  setStr("equipment_name", b.equipment_name, true);
  setStr("serial_number", b.serial_number, true);
  setStr("source_event", b.source_event, true);
  setDate("issue_found_date", b.issue_found_date);

  setStr("description", b.description, false);
  setStr("repair_reason", b.repair_reason, false);
  setStr("troubleshooting_done", b.troubleshooting_done, false);
  setStr("status_notes", b.status_notes, false);

  // Meta
  if (b.priority !== undefined) {
    if (b.priority && !ALLOWED_PRIORITY.has(b.priority)) return res.status(400).send("Invalid priority");
    set.push(`priority = ?`);
    params.push(b.priority || "MEDIUM");
    changed.push("priority");
  }

  const deptValue = (b.department !== undefined) ? b.department : b.category;

  if (deptValue !== undefined) {
    if (deptValue && !ALLOWED_DEPARTMENT.has(deptValue)) {
      return res.status(400).send("Invalid department");
    }
    set.push(`department = ?`);
    params.push(deptValue || "GIG_ESSENTIALS_POWER");
    changed.push("department");
  }

  setUserId("assigned_to_user_id", b.assigned_to_user_id);
  setUserId("reported_by_user_id", b.reported_by_user_id);
  setEntityId("asset_id", b.asset_id);
  setEntityId("location_id", b.location_id);

  // Flex / timeline
  setDate("flex_out_of_service_date", b.flex_out_of_service_date);
  setUserId("flex_out_of_service_by_user_id", b.flex_out_of_service_by_user_id);

  setDate("parts_ordered_date", b.parts_ordered_date);

  setDate("flex_removed_date", b.flex_removed_date);
  setUserId("flex_removed_by_user_id", b.flex_removed_by_user_id);

  setDate("flex_returned_date", b.flex_returned_date);
  setUserId("flex_returned_by_user_id", b.flex_returned_by_user_id);

  // Status (special handling for closed_at)
  let statusWasUpdated = false;
  let newStatus = null;

  if (b.status !== undefined) {
    if (b.status && !ALLOWED_STATUS.has(b.status)) return res.status(400).send("Invalid status");
    statusWasUpdated = true;
    newStatus = b.status || "OPEN";
    if (statusWasUpdated && newStatus !== "DONE") {
      set.push(`archived_done = 0`);
      set.push(`archived_done_at = NULL`);
      set.push(`archived_done_by_user_id = NULL`);
      changed.push("archived_done");
    }
    set.push(`status = ?`);
    params.push(newStatus);
    changed.push("status");
  }

  const userIdFields = [
    ["assigned_to_user_id", b.assigned_to_user_id],
    ["reported_by_user_id", b.reported_by_user_id],
    ["flex_out_of_service_by_user_id", b.flex_out_of_service_by_user_id],
    ["flex_removed_by_user_id", b.flex_removed_by_user_id],
    ["flex_returned_by_user_id", b.flex_returned_by_user_id],
  ];

  for (const [field, rawValue] of userIdFields) {
    if (rawValue === undefined || rawValue === "") continue;
    const n = Number(rawValue);
    if (!Number.isInteger(n) || n <= 0) return res.status(400).send(`Invalid ${field}`);
    if (!(await assertUserInOrg(organization_id, n))) return res.status(400).send(`Invalid ${field}`);
  }

  if (b.asset_id !== undefined && b.asset_id !== "") {
    const assetId = Number(b.asset_id);
    if (!Number.isInteger(assetId) || assetId <= 0) return res.status(400).send("Invalid asset_id");
    try {
      await requireOrgScopedEntity(organization_id, "asset", assetId, ["id"], "Asset");
    } catch (_) {
      return res.status(400).send("Invalid asset_id");
    }
  }

  if (b.location_id !== undefined && b.location_id !== "") {
    const locationId = Number(b.location_id);
    if (!Number.isInteger(locationId) || locationId <= 0) {
      return res.status(400).send("Invalid location_id");
    }
    try {
      await requireOrgScopedEntity(organization_id, "location", locationId, ["id"], "Location");
    } catch (_) {
      return res.status(400).send("Invalid location_id");
    }
  }

  if (set.length === 0) return res.redirect(`/tickets/${ticketId}`);

  // Always touch updated_at
  set.push(`updated_at = CURRENT_TIMESTAMP`);

  // If status changes to DONE or NOT_REPAIRABLE, set closed_at once
  let closedAtSql = "";
  if (statusWasUpdated) {
    closedAtSql = `,
      closed_at = CASE
        WHEN ? IN ('DONE','NOT_REPAIRABLE') AND closed_at IS NULL THEN CURRENT_TIMESTAMP
        WHEN ? NOT IN ('DONE','NOT_REPAIRABLE') THEN NULL
        ELSE closed_at
      END`;
  }

  const sql =
    `UPDATE tickets
     SET ${set.join(", ")}${closedAtSql}
     WHERE organization_id = ? AND id = ?
     LIMIT 1`;

  if (statusWasUpdated) {
    params.push(newStatus, newStatus);
  }

  params.push(organization_id, ticketId);

  await pool.query(sql, params);

  await logActivity({
    organization_id,
    ticket_id: ticketId,
    user_id,
    action: "UPDATED",
    details: `Updated: ${changed.join(", ")}`
  });

  res.redirect(`/tickets/${ticketId}`);
};


exports.addNote = async (req, res) => {
  const organization_id = orgId(req);
  const ticketId = normalizeTicketId(req.params.id);
  if (!ticketId) return res.status(400).send("Invalid ticket id");
  const user_id = req.session.user.id;

  const note = (req.body.note || "").trim();
  if (!note) return res.redirect(`/tickets/${ticketId}`);

  await pool.query(
    `INSERT INTO ticket_notes (organization_id, ticket_id, user_id, note)
     VALUES (?, ?, ?, ?)`,
    [organization_id, ticketId, user_id, note]
  );

  await logActivity({ organization_id, ticket_id: ticketId, user_id, action: "NOTE_ADDED", details: null });
  res.redirect(`/tickets/${ticketId}`);
};

exports.addPart = async (req, res) => {
  const organization_id = orgId(req);
  const ticketId = normalizeTicketId(req.params.id);
  if (!ticketId) return res.status(400).send("Invalid ticket id");
  const user_id = req.session.user.id;

  const part_name = (req.body.part_name || "").trim();
  let qty = Number(req.body.qty);
  if (!Number.isFinite(qty) || qty <= 0) qty = 1;
  const unit_cost = req.body.unit_cost ? Number(req.body.unit_cost) : null;
  const vendor = (req.body.vendor || "").trim() || null;

  if (!part_name) return res.redirect(`/tickets/${ticketId}`);

  await pool.query(
    `INSERT INTO ticket_parts (organization_id, ticket_id, user_id, part_name, qty, unit_cost, vendor)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [organization_id, ticketId, user_id, part_name, qty, unit_cost, vendor]
  );

  await logActivity({ organization_id, ticket_id: ticketId, user_id, action: "PART_ADDED", details: part_name });
  res.redirect(`/tickets/${ticketId}`);
};

exports.addAttachment = async (req, res) => {
  const organization_id = orgId(req);
  const ticketId = normalizeTicketId(req.params.id);
  if (!ticketId) return res.status(400).send("Invalid ticket id");
  const user_id = req.session.user.id;

  if (!req.file) return res.redirect(`/tickets/${ticketId}`);

  await pool.query(
    `INSERT INTO ticket_attachments
     (organization_id, ticket_id, user_id, original_name, stored_name, mime_type, size_bytes)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      organization_id,
      ticketId,
      user_id,
      req.file.originalname,
      req.file.filename,
      req.file.mimetype,
      req.file.size
    ]
  );

  await logActivity({ organization_id, ticket_id: ticketId, user_id, action: "FILE_UPLOADED", details: req.file.originalname });
  res.redirect(`/tickets/${ticketId}`);
};

exports.deleteTicket = async (req, res) => {
  const organization_id = orgId(req);
  const ticketId = normalizeTicketId(req.params.id);
  if (!ticketId) return res.status(400).send("Invalid ticket id");

  // Simple “type DELETE” confirmation (prevents accidental deletes)
  const confirm = String(req.body.confirm || "").trim().toUpperCase();
  if (confirm !== "DELETE") {
    return res.status(400).send('Confirmation required. Type "DELETE" to delete this ticket.');
  }

  // Make sure ticket exists and belongs to org
  const [[ticket]] = await pool.query(
    `SELECT id, equipment_name
     FROM tickets
     WHERE organization_id = ? AND id = ?
     LIMIT 1`,
    [organization_id, ticketId]
  );

  if (!ticket) return res.status(404).send("Ticket not found");

  // Grab attachments BEFORE deleting rows so we can delete files on disk after commit
  const [attachments] = await pool.query(
    `SELECT stored_name
     FROM ticket_attachments
     WHERE organization_id = ? AND ticket_id = ?`,
    [organization_id, ticketId]
  );

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Delete children first (works whether or not you have ON DELETE CASCADE)
    await conn.query(`DELETE FROM ticket_notes WHERE organization_id = ? AND ticket_id = ?`, [organization_id, ticketId]);
    await conn.query(`DELETE FROM ticket_parts WHERE organization_id = ? AND ticket_id = ?`, [organization_id, ticketId]);
    await conn.query(`DELETE FROM ticket_activity WHERE organization_id = ? AND ticket_id = ?`, [organization_id, ticketId]);
    await conn.query(`DELETE FROM ticket_attachments WHERE organization_id = ? AND ticket_id = ?`, [organization_id, ticketId]);

    // Delete the ticket
    await conn.query(`DELETE FROM tickets WHERE organization_id = ? AND id = ? LIMIT 1`, [organization_id, ticketId]);

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  // Delete files from disk (best-effort)
  const uploadsDir = path.join(__dirname, "..", process.env.UPLOAD_DIR || "uploads");
  const results = await Promise.allSettled(
    attachments.map((a) => removeFileIfPresent(path.join(uploadsDir, a.stored_name)))
  );

  results.forEach((result, index) => {
    if (result.status === "rejected") {
      console.warn("Could not delete file:", attachments[index]?.stored_name);
    }
  });

  return res.redirect("/tickets");
};

exports.downloadAttachment = async (req, res) => {
  const organization_id = req.session.user.organization_id;
  const ticketId = normalizeTicketId(req.params.ticketId);
  const attachmentId = normalizeTicketId(req.params.attachmentId);

  if (!ticketId || !attachmentId) return res.status(400).send("Invalid attachment request");

  // Confirm: attachment belongs to this ticket AND org
  const [[row]] = await pool.query(
    `SELECT a.stored_name, a.original_name, a.mime_type
     FROM ticket_attachments a
     JOIN tickets t ON t.id = a.ticket_id
     WHERE a.id = ? AND a.ticket_id = ? AND a.organization_id = ? AND t.organization_id = ?
     LIMIT 1`,
    [attachmentId, ticketId, organization_id, organization_id]
  );

  if (!row) return res.status(404).send("File not found");

  const uploadsDir = path.join(__dirname, "..", process.env.UPLOAD_DIR || "uploads");
  const filePath = path.join(uploadsDir, row.stored_name);

  if (!fs.existsSync(filePath)) return res.status(404).send("File missing on server");

  res.setHeader("Content-Type", row.mime_type);
  res.setHeader("Content-Disposition", `attachment; filename="${safeDownloadName(row.original_name)}"`);
  return res.sendFile(filePath);
};

exports.archiveDone = async (req, res) => {
  const organization_id = orgId(req);
  const ticketId = normalizeTicketId(req.params.id);
  if (!ticketId) return res.status(400).send("Invalid ticket id");
  const user_id = req.session.user.id;

  const [[ticket]] = await pool.query(
    `SELECT id, status, IFNULL(archived_done,0) AS archived_done
     FROM tickets
     WHERE organization_id = ? AND id = ?
     LIMIT 1`,
    [organization_id, ticketId]
  );

  if (!ticket) return res.status(404).send("Ticket not found");
  if (ticket.status !== "DONE") return res.status(400).send("Ticket must be DONE to archive.");
  if (Number(ticket.archived_done) === 1) return res.redirect(`/tickets/${ticketId}`);

  await pool.query(
    `UPDATE tickets
     SET archived_done = 1,
         archived_done_at = CURRENT_TIMESTAMP,
         archived_done_by_user_id = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE organization_id = ? AND id = ?
     LIMIT 1`,
    [user_id, organization_id, ticketId]
  );

  await logActivity({
    organization_id,
    ticket_id: ticketId,
    user_id,
    action: "ARCHIVED_DONE",
    details: "Moved to Done archive."
  });

  // send them back where they came from if provided
  const returnTo = safeTicketsReturnTo(req.body.returnTo, "");
  if (returnTo) return res.redirect(returnTo);
  if (returnTo.startsWith("/tickets")) return res.redirect(returnTo);
  return res.redirect("/tickets?view=done");
};

exports.unarchiveDone = async (req, res) => {
  const organization_id = orgId(req);
  const ticketId = normalizeTicketId(req.params.id);
  if (!ticketId) return res.status(400).send("Invalid ticket id");
  const user_id = req.session.user.id;

  const [[ticket]] = await pool.query(
    `SELECT id, status, IFNULL(archived_done,0) AS archived_done
     FROM tickets
     WHERE organization_id = ? AND id = ?
     LIMIT 1`,
    [organization_id, ticketId]
  );

  if (!ticket) return res.status(404).send("Ticket not found");
  if (ticket.status !== "DONE") return res.status(400).send("Only DONE tickets can be unarchived.");
  if (Number(ticket.archived_done) === 0) return res.redirect(`/tickets/${ticketId}`);

  await pool.query(
    `UPDATE tickets
     SET archived_done = 0,
         archived_done_at = NULL,
         archived_done_by_user_id = NULL,
         updated_at = CURRENT_TIMESTAMP
     WHERE organization_id = ? AND id = ?
     LIMIT 1`,
    [organization_id, ticketId]
  );

  await logActivity({
    organization_id,
    ticket_id: ticketId,
    user_id,
    action: "UNARCHIVED_DONE",
    details: "Removed from Done archive."
  });

  const returnTo = safeTicketsReturnTo(req.body.returnTo, "");
  if (returnTo) return res.redirect(returnTo);
  return res.redirect(`/tickets/${ticketId}`);
};
