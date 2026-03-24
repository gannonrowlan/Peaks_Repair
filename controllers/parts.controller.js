const inventoryService = require("../services/inventory.service");
const { listVendorOptions } = require("../services/org-access.service");
const { safeReturnTo } = require("../utils/safe-return-to");
const { clientIp, currentUserId, isAppError, orgId } = require("./helpers");

function formModel(overrides = {}) {
  return {
    error: null,
    form: {
      sku: "",
      part_name: "",
      manufacturer: "",
      vendor_id: "",
      quantity_on_hand: "0",
      reorder_point: "0",
      unit_cost: "",
      storage_location: "",
      notes: "",
      active: true,
      ...overrides,
    },
  };
}

async function renderForm(req, res, options = {}) {
  const vendors = await listVendorOptions(orgId(req));

  return res.render("parts/form", {
    vendors,
    ...formModel(options.form),
    error: options.error || null,
    isEdit: Boolean(options.partId),
    partId: options.partId || null,
  });
}

function redirectWithError(returnTo, message) {
  const target = safeReturnTo(returnTo || "/parts");
  const separator = target.includes("?") ? "&" : "?";
  return `${target}${separator}error=${encodeURIComponent(message)}`;
}

exports.list = async (req, res) => {
  const parts = await inventoryService.listParts(orgId(req), req.query);

  return res.render("parts/list", {
    parts,
    filters: {
      q: req.query.q || "",
      lowStock: req.query.lowStock || "",
      active: req.query.active || "",
    },
    error: req.query.error || null,
  });
};

exports.detail = async (req, res) => {
  const detail = await inventoryService.getPartDetail(orgId(req), Number(req.params.id));
  const vendors = await listVendorOptions(orgId(req));

  return res.render("parts/detail", {
    ...detail,
    vendors,
    error: req.query.error || null,
  });
};

exports.getNew = async (req, res) => {
  return renderForm(req, res);
};

exports.postNew = async (req, res) => {
  try {
    const partId = await inventoryService.createPart({
      organizationId: orgId(req),
      userId: currentUserId(req),
      body: req.body,
      ipAddress: clientIp(req),
    });

    return res.redirect(`/parts/${partId}`);
  } catch (error) {
    if (!isAppError(error)) throw error;
    return renderForm(req, res, {
      error: error.message,
      form: req.body,
    });
  }
};

exports.getEdit = async (req, res) => {
  const { part } = await inventoryService.getPartDetail(orgId(req), Number(req.params.id));

  return renderForm(req, res, {
    partId: part.id,
    form: {
      sku: part.sku,
      part_name: part.part_name,
      manufacturer: part.manufacturer || "",
      vendor_id: part.vendor_id || "",
      quantity_on_hand: String(part.quantity_on_hand ?? 0),
      reorder_point: String(part.reorder_point ?? 0),
      unit_cost: part.unit_cost === null ? "" : String(part.unit_cost),
      storage_location: part.storage_location || "",
      notes: part.notes || "",
      active: Boolean(part.active),
    },
  });
};

exports.postEdit = async (req, res) => {
  const partId = Number(req.params.id);

  try {
    await inventoryService.updatePart({
      organizationId: orgId(req),
      partId,
      userId: currentUserId(req),
      body: req.body,
      ipAddress: clientIp(req),
    });

    return res.redirect(`/parts/${partId}`);
  } catch (error) {
    if (!isAppError(error)) throw error;
    return renderForm(req, res, {
      partId,
      error: error.message,
      form: req.body,
    });
  }
};

exports.receiveStock = async (req, res) => {
  try {
    await inventoryService.receiveStock({
      organizationId: orgId(req),
      partId: Number(req.params.id),
      quantity: req.body.quantity,
      unitCost: req.body.unit_cost,
      notes: req.body.notes,
      userId: currentUserId(req),
      ipAddress: clientIp(req),
    });

    return res.redirect(safeReturnTo(req.body.returnTo, `/parts/${req.params.id}`));
  } catch (error) {
    if (!isAppError(error)) throw error;
    return res.redirect(
      redirectWithError(req.body.returnTo || `/parts/${req.params.id}`, error.message)
    );
  }
};

exports.adjustInventory = async (req, res) => {
  try {
    await inventoryService.adjustInventory({
      organizationId: orgId(req),
      partId: Number(req.params.id),
      quantityChange: req.body.quantity_change,
      notes: req.body.notes,
      userId: currentUserId(req),
      ipAddress: clientIp(req),
    });

    return res.redirect(safeReturnTo(req.body.returnTo, `/parts/${req.params.id}`));
  } catch (error) {
    if (!isAppError(error)) throw error;
    return res.redirect(
      redirectWithError(req.body.returnTo || `/parts/${req.params.id}`, error.message)
    );
  }
};

exports.useOnTicket = async (req, res) => {
  try {
    await inventoryService.usePartOnTicket({
      organizationId: orgId(req),
      ticketId: Number(req.params.ticketId),
      partId: Number(req.body.part_id),
      quantity: req.body.quantity,
      notes: req.body.notes,
      userId: currentUserId(req),
      ipAddress: clientIp(req),
    });

    return res.redirect(safeReturnTo(req.body.returnTo, `/tickets/${req.params.ticketId}`));
  } catch (error) {
    if (!isAppError(error)) throw error;
    return res.redirect(
      redirectWithError(req.body.returnTo || `/tickets/${req.params.ticketId}`, error.message)
    );
  }
};
