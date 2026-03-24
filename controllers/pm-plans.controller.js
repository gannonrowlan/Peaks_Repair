const pmPlansService = require("../services/pm-plans.service");
const {
  PM_FREQUENCY_TYPES,
  PRIORITIES,
} = require("../services/constants");
const {
  listActiveUsers,
  listAssetOptions,
  listLocationOptions,
} = require("../services/org-access.service");
const { clientIp, currentUserId, isAppError, orgId } = require("./helpers");

function formModel(overrides = {}) {
  return {
    error: null,
    form: {
      plan_name: "",
      frequency_type: "MONTHLY",
      frequency_interval: "1",
      next_due_at: "",
      active: true,
      instructions: "",
      priority: "MEDIUM",
      assigned_to_user_id: "",
      asset_id: "",
      location_id: "",
      ...overrides,
    },
  };
}

async function loadOptions(organizationId) {
  const [assets, locations, users] = await Promise.all([
    listAssetOptions(organizationId, { activeOnly: true }),
    listLocationOptions(organizationId),
    listActiveUsers(organizationId),
  ]);

  return {
    assets,
    locations,
    users,
    frequencyOptions: PM_FREQUENCY_TYPES,
    priorityOptions: PRIORITIES,
  };
}

async function renderForm(req, res, options = {}) {
  const organizationId = orgId(req);
  const viewData = await loadOptions(organizationId);

  return res.render("pm_plans/form", {
    ...viewData,
    ...formModel(options.form),
    error: options.error || null,
    isEdit: Boolean(options.pmPlanId),
    pmPlanId: options.pmPlanId || null,
  });
}

exports.list = async (req, res) => {
  const organizationId = orgId(req);
  const [pmPlans, options] = await Promise.all([
    pmPlansService.listPmPlans(organizationId, req.query),
    loadOptions(organizationId),
  ]);

  return res.render("pm_plans/list", {
    pmPlans,
    ...options,
    filters: {
      q: req.query.q || "",
      active: req.query.active || "",
    },
  });
};

exports.detail = async (req, res) => {
  const organizationId = orgId(req);
  const [detail, options] = await Promise.all([
    pmPlansService.getPmPlanDetail(organizationId, Number(req.params.id)),
    loadOptions(organizationId),
  ]);

  return res.render("pm_plans/detail", {
    ...detail,
    ...options,
    error: req.query.error || null,
  });
};

exports.getNew = async (req, res) => {
  return renderForm(req, res);
};

exports.postNew = async (req, res) => {
  try {
    const pmPlanId = await pmPlansService.createPmPlan({
      organizationId: orgId(req),
      userId: currentUserId(req),
      body: req.body,
      ipAddress: clientIp(req),
    });

    return res.redirect(`/pm-plans/${pmPlanId}`);
  } catch (error) {
    if (!isAppError(error)) throw error;
    return renderForm(req, res, {
      error: error.message,
      form: req.body,
    });
  }
};

exports.getEdit = async (req, res) => {
  const organizationId = orgId(req);
  const { plan } = await pmPlansService.getPmPlanDetail(organizationId, Number(req.params.id));

  return renderForm(req, res, {
    pmPlanId: plan.id,
    form: {
      plan_name: plan.plan_name,
      frequency_type: plan.frequency_type,
      frequency_interval: String(plan.frequency_interval || 1),
      next_due_at: plan.next_due_at
        ? String(plan.next_due_at).slice(0, 16).replace(" ", "T")
        : "",
      active: Boolean(plan.active),
      instructions: plan.instructions || "",
      priority: plan.priority,
      assigned_to_user_id: plan.assigned_to_user_id || "",
      asset_id: plan.asset_id || "",
      location_id: plan.location_id || "",
    },
  });
};

exports.postEdit = async (req, res) => {
  const pmPlanId = Number(req.params.id);

  try {
    await pmPlansService.updatePmPlan({
      organizationId: orgId(req),
      pmPlanId,
      userId: currentUserId(req),
      body: req.body,
      ipAddress: clientIp(req),
    });

    return res.redirect(`/pm-plans/${pmPlanId}`);
  } catch (error) {
    if (!isAppError(error)) throw error;
    return renderForm(req, res, {
      pmPlanId,
      error: error.message,
      form: req.body,
    });
  }
};

exports.generateNow = async (req, res) => {
  try {
    const ticketId = await pmPlansService.generatePmTicketNow({
      organizationId: orgId(req),
      pmPlanId: Number(req.params.id),
      userId: currentUserId(req),
      ipAddress: clientIp(req),
    });

    return res.redirect(`/tickets/${ticketId}`);
  } catch (error) {
    if (!isAppError(error)) throw error;
    return res.redirect(`/pm-plans/${req.params.id}?error=${encodeURIComponent(error.message)}`);
  }
};
