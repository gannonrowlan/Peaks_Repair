const pool = require("../db/pool");
const workRequestsService = require("../services/work-requests.service");
const { PRIORITIES, WORK_REQUEST_SOURCES, WORK_REQUEST_STATUSES } = require("../services/constants");
const {
  DEPARTMENTS,
} = require("../services/constants");
const {
  listActiveUsers,
  listAssetOptions,
  listLocationOptions,
} = require("../services/org-access.service");
const portalRateLimit = require("../middleware/portal-rate-limit");
const { clientIp, currentUserId, isAppError, orgId } = require("./helpers");

function formModel(overrides = {}) {
  return {
    error: null,
    form: {
      submitted_by_name: "",
      submitted_by_email: "",
      source: "INTERNAL_USER",
      title: "",
      description: "",
      location_id: "",
      asset_id: "",
      priority: "MEDIUM",
      admin_notes: "",
      ...overrides,
    },
  };
}

async function loadOptions(organizationId) {
  const [assets, locations, users] = await Promise.all([
    listAssetOptions(organizationId),
    listLocationOptions(organizationId),
    listActiveUsers(organizationId),
  ]);

  return {
    assets,
    locations,
    users,
    priorityOptions: PRIORITIES,
    sourceOptions: WORK_REQUEST_SOURCES,
    statusOptions: WORK_REQUEST_STATUSES,
    departmentOptions: DEPARTMENTS,
  };
}

exports.list = async (req, res) => {
  const organizationId = orgId(req);
  const [result, options] = await Promise.all([
    workRequestsService.listWorkRequests(organizationId, req.query),
    loadOptions(organizationId),
  ]);

  return res.render("work_requests/list", {
    workRequests: result.rows,
    counts: result.counts,
    filters: {
      q: req.query.q || "",
      status: req.query.status || "",
      source: req.query.source || "",
    },
    ...options,
  });
};

exports.detail = async (req, res) => {
  const organizationId = orgId(req);
  const [detail, options] = await Promise.all([
    workRequestsService.getWorkRequestDetail(organizationId, Number(req.params.id)),
    loadOptions(organizationId),
  ]);

  return res.render("work_requests/detail", {
    ...detail,
    ...options,
    error: req.query.error || null,
  });
};

exports.getNew = async (req, res) => {
  const organizationId = orgId(req);
  const options = await loadOptions(organizationId);

  return res.render("work_requests/form", {
    ...options,
    ...formModel({
      submitted_by_name: req.session.user.name,
      submitted_by_email: req.session.user.email,
      source: "INTERNAL_USER",
    }),
    isPortal: false,
  });
};

exports.postNew = async (req, res) => {
  const organizationId = orgId(req);

  try {
    const requestId = await workRequestsService.createWorkRequest({
      organizationId,
      userId: currentUserId(req),
      defaultSource: "INTERNAL_USER",
      ipAddress: clientIp(req),
      body: {
        ...req.body,
        submitted_by_name: req.session.user.name,
        submitted_by_email: req.session.user.email,
        source: "INTERNAL_USER",
      },
    });

    return res.redirect(`/work-requests/${requestId}`);
  } catch (error) {
    if (!isAppError(error)) throw error;
    const options = await loadOptions(organizationId);

    return res.status(error.status || 400).render("work_requests/form", {
      ...options,
      ...formModel({
        ...req.body,
        submitted_by_name: req.session.user.name,
        submitted_by_email: req.session.user.email,
        source: "INTERNAL_USER",
      }),
      error: error.message,
      isPortal: false,
    });
  }
};

exports.approve = async (req, res) => {
  try {
    await workRequestsService.updateWorkRequestDecision({
      organizationId: orgId(req),
      workRequestId: Number(req.params.id),
      userId: currentUserId(req),
      status: "APPROVED",
      adminNotes: req.body.admin_notes,
      ipAddress: clientIp(req),
    });

    return res.redirect(`/work-requests/${req.params.id}`);
  } catch (error) {
    if (!isAppError(error)) throw error;
    return res.redirect(`/work-requests/${req.params.id}?error=${encodeURIComponent(error.message)}`);
  }
};

exports.decline = async (req, res) => {
  try {
    await workRequestsService.updateWorkRequestDecision({
      organizationId: orgId(req),
      workRequestId: Number(req.params.id),
      userId: currentUserId(req),
      status: "DECLINED",
      adminNotes: req.body.admin_notes,
      ipAddress: clientIp(req),
    });

    return res.redirect(`/work-requests/${req.params.id}`);
  } catch (error) {
    if (!isAppError(error)) throw error;
    return res.redirect(`/work-requests/${req.params.id}?error=${encodeURIComponent(error.message)}`);
  }
};

exports.convert = async (req, res) => {
  try {
    const ticketId = await workRequestsService.convertWorkRequestToTicket({
      organizationId: orgId(req),
      workRequestId: Number(req.params.id),
      userId: currentUserId(req),
      assignedToUserId: req.body.assigned_to_user_id || null,
      department: req.body.department || "GIG_ESSENTIALS_POWER",
      ipAddress: clientIp(req),
    });

    return res.redirect(`/tickets/${ticketId}`);
  } catch (error) {
    if (!isAppError(error)) throw error;
    return res.redirect(`/work-requests/${req.params.id}?error=${encodeURIComponent(error.message)}`);
  }
};

async function loadPortalOrganization(organizationId) {
  const [[organization]] = await pool.query(
    `SELECT id, name
     FROM organizations
     WHERE id = ?
     LIMIT 1`,
    [organizationId]
  );

  return organization || null;
}

exports.getPortalForm = async (req, res) => {
  const organizationId = Number(req.params.orgId);
  const organization = await loadPortalOrganization(organizationId);
  if (!organization) return res.status(404).send("Portal not found.");

  const locations = await listLocationOptions(organizationId);

  return res.render("portal/request_form", {
    organization,
    locations,
    priorityOptions: PRIORITIES,
    error: null,
    form: {
      submitted_by_name: "",
      submitted_by_email: "",
      title: "",
      description: "",
      location_id: "",
      priority: "MEDIUM",
      company: "",
    },
  });
};

exports.postPortalForm = async (req, res) => {
  const organizationId = Number(req.params.orgId);
  const organization = await loadPortalOrganization(organizationId);
  if (!organization) return res.status(404).send("Portal not found.");

  const locations = await listLocationOptions(organizationId);

  if (portalRateLimit.isBlocked(req)) {
    return res.status(429).render("portal/request_form", {
      organization,
      locations,
      priorityOptions: PRIORITIES,
      error: "Too many submissions. Please wait a bit and try again.",
      form: req.body,
    });
  }

  if (String(req.body.company || "").trim()) {
    portalRateLimit.recordAttempt(req);
    return res.redirect(`/portal/${organizationId}/request/thanks`);
  }

  try {
    await workRequestsService.createWorkRequest({
      organizationId,
      userId: null,
      defaultSource: "PORTAL",
      ipAddress: clientIp(req),
      body: {
        submitted_by_name: req.body.submitted_by_name,
        submitted_by_email: req.body.submitted_by_email,
        source: "PORTAL",
        title: req.body.title,
        description: req.body.description,
        location_id: req.body.location_id,
        asset_id: null,
        priority: req.body.priority,
      },
    });

    portalRateLimit.recordAttempt(req);
    return res.redirect(`/portal/${organizationId}/request/thanks`);
  } catch (error) {
    portalRateLimit.recordAttempt(req);

    if (!isAppError(error)) throw error;

    return res.status(error.status || 400).render("portal/request_form", {
      organization,
      locations,
      priorityOptions: PRIORITIES,
      error: error.message,
      form: req.body,
    });
  }
};

exports.portalThanks = async (req, res) => {
  const organizationId = Number(req.params.orgId);
  const organization = await loadPortalOrganization(organizationId);
  if (!organization) return res.status(404).send("Portal not found.");

  return res.render("portal/request_thanks", {
    organization,
  });
};
