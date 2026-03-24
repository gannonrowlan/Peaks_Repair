const inventoryService = require("../services/inventory.service");
const { PURCHASE_ORDER_STATUSES } = require("../services/constants");
const { listPartOptions, listVendorOptions } = require("../services/org-access.service");
const { clientIp, currentUserId, isAppError, orgId } = require("./helpers");

function formModel(overrides = {}) {
  return {
    error: null,
    form: {
      po_number: "",
      vendor_id: "",
      status: "DRAFT",
      notes: "",
      ...overrides,
    },
  };
}

async function renderForm(req, res, options = {}) {
  const vendors = await listVendorOptions(orgId(req));

  return res.render("purchase_orders/form", {
    vendors,
    statusOptions: PURCHASE_ORDER_STATUSES,
    ...formModel(options.form),
    error: options.error || null,
    isEdit: Boolean(options.purchaseOrderId),
    purchaseOrderId: options.purchaseOrderId || null,
  });
}

exports.list = async (req, res) => {
  const purchaseOrders = await inventoryService.listPurchaseOrders(orgId(req), req.query);

  return res.render("purchase_orders/list", {
    purchaseOrders,
    filters: {
      q: req.query.q || "",
      status: req.query.status || "",
    },
    statusOptions: PURCHASE_ORDER_STATUSES,
  });
};

exports.detail = async (req, res) => {
  const [detail, parts, vendors] = await Promise.all([
    inventoryService.getPurchaseOrderDetail(orgId(req), Number(req.params.id)),
    listPartOptions(orgId(req), { activeOnly: false }),
    listVendorOptions(orgId(req)),
  ]);

  return res.render("purchase_orders/detail", {
    ...detail,
    parts,
    vendors,
    statusOptions: PURCHASE_ORDER_STATUSES,
    error: req.query.error || null,
  });
};

exports.getNew = async (req, res) => {
  return renderForm(req, res);
};

exports.postNew = async (req, res) => {
  try {
    const purchaseOrderId = await inventoryService.createPurchaseOrder({
      organizationId: orgId(req),
      userId: currentUserId(req),
      body: req.body,
      ipAddress: clientIp(req),
    });

    return res.redirect(`/purchase-orders/${purchaseOrderId}`);
  } catch (error) {
    if (!isAppError(error)) throw error;
    return renderForm(req, res, {
      error: error.message,
      form: req.body,
    });
  }
};

exports.getEdit = async (req, res) => {
  const { purchaseOrder } = await inventoryService.getPurchaseOrderDetail(
    orgId(req),
    Number(req.params.id)
  );

  return renderForm(req, res, {
    purchaseOrderId: purchaseOrder.id,
    form: {
      po_number: purchaseOrder.po_number,
      vendor_id: purchaseOrder.vendor_id || "",
      status: purchaseOrder.status,
      notes: purchaseOrder.notes || "",
    },
  });
};

exports.postEdit = async (req, res) => {
  const purchaseOrderId = Number(req.params.id);

  try {
    await inventoryService.updatePurchaseOrder({
      organizationId: orgId(req),
      purchaseOrderId,
      userId: currentUserId(req),
      body: req.body,
      ipAddress: clientIp(req),
    });

    return res.redirect(`/purchase-orders/${purchaseOrderId}`);
  } catch (error) {
    if (!isAppError(error)) throw error;
    return renderForm(req, res, {
      purchaseOrderId,
      error: error.message,
      form: req.body,
    });
  }
};

exports.addItem = async (req, res) => {
  try {
    await inventoryService.addPurchaseOrderItem({
      organizationId: orgId(req),
      purchaseOrderId: Number(req.params.id),
      userId: currentUserId(req),
      body: req.body,
      ipAddress: clientIp(req),
    });

    return res.redirect(`/purchase-orders/${req.params.id}`);
  } catch (error) {
    if (!isAppError(error)) throw error;
    return res.redirect(
      `/purchase-orders/${req.params.id}?error=${encodeURIComponent(error.message)}`
    );
  }
};

exports.receive = async (req, res) => {
  try {
    await inventoryService.receivePurchaseOrder({
      organizationId: orgId(req),
      purchaseOrderId: Number(req.params.id),
      userId: currentUserId(req),
      ipAddress: clientIp(req),
    });

    return res.redirect(`/purchase-orders/${req.params.id}`);
  } catch (error) {
    if (!isAppError(error)) throw error;
    return res.redirect(
      `/purchase-orders/${req.params.id}?error=${encodeURIComponent(error.message)}`
    );
  }
};
