const assetsService = require("../../services/assets.service");
const locationsService = require("../../services/locations.service");
const workRequestsService = require("../../services/work-requests.service");
const pmPlansService = require("../../services/pm-plans.service");
const inventoryService = require("../../services/inventory.service");
const { sendJson } = require("../../middleware/api");
const { clientIp, currentUserId, orgId } = require("../helpers");

function normalizeWorkRequestBody(req) {
  if (req.body.submitted_by_name || req.body.submitted_by_email) {
    return req.body;
  }

  return {
    ...req.body,
    submitted_by_name: req.session.user.name,
    submitted_by_email: req.session.user.email,
    source: "INTERNAL_USER",
  };
}

exports.listAssets = async (req, res) => {
  const assets = await assetsService.listAssets(orgId(req), req.query);
  return sendJson(res, 200, assets);
};

exports.getAsset = async (req, res) => {
  const detail = await assetsService.getAssetDetail(orgId(req), Number(req.params.id));
  return sendJson(res, 200, detail);
};

exports.createAsset = async (req, res) => {
  const id = await assetsService.createAsset({
    organizationId: orgId(req),
    userId: currentUserId(req),
    body: req.body,
    ipAddress: clientIp(req),
  });
  const detail = await assetsService.getAssetDetail(orgId(req), id);
  return sendJson(res, 201, detail);
};

exports.updateAsset = async (req, res) => {
  await assetsService.updateAsset({
    organizationId: orgId(req),
    assetId: Number(req.params.id),
    userId: currentUserId(req),
    body: req.body,
    ipAddress: clientIp(req),
  });
  const detail = await assetsService.getAssetDetail(orgId(req), Number(req.params.id));
  return sendJson(res, 200, detail);
};

exports.listLocations = async (req, res) => {
  const locations = await locationsService.listLocations(orgId(req), req.query);
  return sendJson(res, 200, locations);
};

exports.getLocation = async (req, res) => {
  const detail = await locationsService.getLocationDetail(orgId(req), Number(req.params.id));
  return sendJson(res, 200, detail);
};

exports.createLocation = async (req, res) => {
  const id = await locationsService.createLocation({
    organizationId: orgId(req),
    userId: currentUserId(req),
    body: req.body,
    ipAddress: clientIp(req),
  });
  const detail = await locationsService.getLocationDetail(orgId(req), id);
  return sendJson(res, 201, detail);
};

exports.updateLocation = async (req, res) => {
  await locationsService.updateLocation({
    organizationId: orgId(req),
    locationId: Number(req.params.id),
    userId: currentUserId(req),
    body: req.body,
    ipAddress: clientIp(req),
  });
  const detail = await locationsService.getLocationDetail(orgId(req), Number(req.params.id));
  return sendJson(res, 200, detail);
};

exports.listWorkRequests = async (req, res) => {
  const result = await workRequestsService.listWorkRequests(orgId(req), req.query);
  return sendJson(res, 200, result);
};

exports.getWorkRequest = async (req, res) => {
  const detail = await workRequestsService.getWorkRequestDetail(orgId(req), Number(req.params.id));
  return sendJson(res, 200, detail);
};

exports.createWorkRequest = async (req, res) => {
  const id = await workRequestsService.createWorkRequest({
    organizationId: orgId(req),
    userId: currentUserId(req),
    body: normalizeWorkRequestBody(req),
    defaultSource: req.body.source || "INTERNAL_USER",
    ipAddress: clientIp(req),
  });
  const detail = await workRequestsService.getWorkRequestDetail(orgId(req), id);
  return sendJson(res, 201, detail);
};

exports.approveWorkRequest = async (req, res) => {
  await workRequestsService.updateWorkRequestDecision({
    organizationId: orgId(req),
    workRequestId: Number(req.params.id),
    userId: currentUserId(req),
    status: "APPROVED",
    adminNotes: req.body.admin_notes,
    ipAddress: clientIp(req),
  });
  const detail = await workRequestsService.getWorkRequestDetail(orgId(req), Number(req.params.id));
  return sendJson(res, 200, detail);
};

exports.declineWorkRequest = async (req, res) => {
  await workRequestsService.updateWorkRequestDecision({
    organizationId: orgId(req),
    workRequestId: Number(req.params.id),
    userId: currentUserId(req),
    status: "DECLINED",
    adminNotes: req.body.admin_notes,
    ipAddress: clientIp(req),
  });
  const detail = await workRequestsService.getWorkRequestDetail(orgId(req), Number(req.params.id));
  return sendJson(res, 200, detail);
};

exports.convertWorkRequest = async (req, res) => {
  const ticketId = await workRequestsService.convertWorkRequestToTicket({
    organizationId: orgId(req),
    workRequestId: Number(req.params.id),
    userId: currentUserId(req),
    assignedToUserId: req.body.assigned_to_user_id || null,
    department: req.body.department,
    ipAddress: clientIp(req),
  });
  return sendJson(res, 200, { ticketId });
};

exports.listPmPlans = async (req, res) => {
  const plans = await pmPlansService.listPmPlans(orgId(req), req.query);
  return sendJson(res, 200, plans);
};

exports.getPmPlan = async (req, res) => {
  const detail = await pmPlansService.getPmPlanDetail(orgId(req), Number(req.params.id));
  return sendJson(res, 200, detail);
};

exports.createPmPlan = async (req, res) => {
  const id = await pmPlansService.createPmPlan({
    organizationId: orgId(req),
    userId: currentUserId(req),
    body: req.body,
    ipAddress: clientIp(req),
  });
  const detail = await pmPlansService.getPmPlanDetail(orgId(req), id);
  return sendJson(res, 201, detail);
};

exports.updatePmPlan = async (req, res) => {
  await pmPlansService.updatePmPlan({
    organizationId: orgId(req),
    pmPlanId: Number(req.params.id),
    userId: currentUserId(req),
    body: req.body,
    ipAddress: clientIp(req),
  });
  const detail = await pmPlansService.getPmPlanDetail(orgId(req), Number(req.params.id));
  return sendJson(res, 200, detail);
};

exports.generatePmPlan = async (req, res) => {
  const ticketId = await pmPlansService.generatePmTicketNow({
    organizationId: orgId(req),
    pmPlanId: Number(req.params.id),
    userId: currentUserId(req),
    ipAddress: clientIp(req),
  });
  return sendJson(res, 200, { ticketId });
};

exports.listParts = async (req, res) => {
  const parts = await inventoryService.listParts(orgId(req), req.query);
  return sendJson(res, 200, parts);
};

exports.getPart = async (req, res) => {
  const detail = await inventoryService.getPartDetail(orgId(req), Number(req.params.id));
  return sendJson(res, 200, detail);
};

exports.createPart = async (req, res) => {
  const id = await inventoryService.createPart({
    organizationId: orgId(req),
    userId: currentUserId(req),
    body: req.body,
    ipAddress: clientIp(req),
  });
  const detail = await inventoryService.getPartDetail(orgId(req), id);
  return sendJson(res, 201, detail);
};

exports.updatePart = async (req, res) => {
  await inventoryService.updatePart({
    organizationId: orgId(req),
    partId: Number(req.params.id),
    userId: currentUserId(req),
    body: req.body,
    ipAddress: clientIp(req),
  });
  const detail = await inventoryService.getPartDetail(orgId(req), Number(req.params.id));
  return sendJson(res, 200, detail);
};

exports.receivePart = async (req, res) => {
  await inventoryService.receiveStock({
    organizationId: orgId(req),
    partId: Number(req.params.id),
    quantity: req.body.quantity,
    unitCost: req.body.unit_cost,
    notes: req.body.notes,
    userId: currentUserId(req),
    ipAddress: clientIp(req),
  });
  const detail = await inventoryService.getPartDetail(orgId(req), Number(req.params.id));
  return sendJson(res, 200, detail);
};

exports.adjustPart = async (req, res) => {
  await inventoryService.adjustInventory({
    organizationId: orgId(req),
    partId: Number(req.params.id),
    quantityChange: req.body.quantity_change,
    notes: req.body.notes,
    userId: currentUserId(req),
    ipAddress: clientIp(req),
  });
  const detail = await inventoryService.getPartDetail(orgId(req), Number(req.params.id));
  return sendJson(res, 200, detail);
};
