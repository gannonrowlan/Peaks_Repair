const inventoryService = require("../services/inventory.service");
const { clientIp, currentUserId, isAppError, orgId } = require("./helpers");

function formModel(overrides = {}) {
  return {
    error: null,
    form: {
      name: "",
      code: "",
      contact_name: "",
      contact_email: "",
      phone: "",
      notes: "",
      active: true,
      ...overrides,
    },
  };
}

function renderForm(res, options = {}) {
  return res.render("vendors/form", {
    ...formModel(options.form),
    error: options.error || null,
    isEdit: Boolean(options.vendorId),
    vendorId: options.vendorId || null,
  });
}

exports.list = async (req, res) => {
  const vendors = await inventoryService.listVendors(orgId(req), req.query);

  return res.render("vendors/list", {
    vendors,
    filters: {
      q: req.query.q || "",
    },
    error: req.query.error || null,
  });
};

exports.detail = async (req, res) => {
  const detail = await inventoryService.getVendorDetail(orgId(req), Number(req.params.id));

  return res.render("vendors/detail", {
    ...detail,
    error: req.query.error || null,
  });
};

exports.getNew = async (req, res) => {
  return renderForm(res);
};

exports.postNew = async (req, res) => {
  try {
    const vendorId = await inventoryService.createVendor({
      organizationId: orgId(req),
      userId: currentUserId(req),
      body: req.body,
      ipAddress: clientIp(req),
    });

    return res.redirect(`/vendors/${vendorId}`);
  } catch (error) {
    if (!isAppError(error)) throw error;
    return renderForm(res, {
      error: error.message,
      form: req.body,
    });
  }
};

exports.getEdit = async (req, res) => {
  const { vendor } = await inventoryService.getVendorDetail(orgId(req), Number(req.params.id));

  return renderForm(res, {
    vendorId: vendor.id,
    form: {
      name: vendor.name,
      code: vendor.code || "",
      contact_name: vendor.contact_name || "",
      contact_email: vendor.contact_email || "",
      phone: vendor.phone || "",
      notes: vendor.notes || "",
      active: Boolean(vendor.active),
    },
  });
};

exports.postEdit = async (req, res) => {
  const vendorId = Number(req.params.id);

  try {
    await inventoryService.updateVendor({
      organizationId: orgId(req),
      vendorId,
      userId: currentUserId(req),
      body: req.body,
      ipAddress: clientIp(req),
    });

    return res.redirect(`/vendors/${vendorId}`);
  } catch (error) {
    if (!isAppError(error)) throw error;
    return renderForm(res, {
      vendorId,
      error: error.message,
      form: req.body,
    });
  }
};

exports.delete = async (req, res) => {
  try {
    await inventoryService.deleteVendor({
      organizationId: orgId(req),
      vendorId: Number(req.params.id),
      userId: currentUserId(req),
      ipAddress: clientIp(req),
    });

    return res.redirect("/vendors");
  } catch (error) {
    if (!isAppError(error)) throw error;
    return res.redirect(`/vendors/${req.params.id}?error=${encodeURIComponent(error.message)}`);
  }
};
