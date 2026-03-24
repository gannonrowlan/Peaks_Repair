const express = require("express");
const router = express.Router();

const cmms = require("../controllers/api/cmms.controller");
const { asyncApi } = require("../middleware/api");
const { requireAuth, requireRole } = require("../middleware/auth");
const { requirePositiveIntParam } = require("../middleware/validate");

router.use(requireAuth);

router.get("/assets", asyncApi(cmms.listAssets));
router.post("/assets", requireRole("OWNER", "ADMIN", "MANAGER"), asyncApi(cmms.createAsset));
router.get("/assets/:id", requirePositiveIntParam("id"), asyncApi(cmms.getAsset));
router.put("/assets/:id", requireRole("OWNER", "ADMIN", "MANAGER"), requirePositiveIntParam("id"), asyncApi(cmms.updateAsset));

router.get("/locations", asyncApi(cmms.listLocations));
router.post("/locations", requireRole("OWNER", "ADMIN", "MANAGER"), asyncApi(cmms.createLocation));
router.get("/locations/:id", requirePositiveIntParam("id"), asyncApi(cmms.getLocation));
router.put("/locations/:id", requireRole("OWNER", "ADMIN", "MANAGER"), requirePositiveIntParam("id"), asyncApi(cmms.updateLocation));

router.get("/work-requests", asyncApi(cmms.listWorkRequests));
router.post("/work-requests", asyncApi(cmms.createWorkRequest));
router.get("/work-requests/:id", requirePositiveIntParam("id"), asyncApi(cmms.getWorkRequest));
router.post("/work-requests/:id/approve", requireRole("OWNER", "ADMIN", "MANAGER"), requirePositiveIntParam("id"), asyncApi(cmms.approveWorkRequest));
router.post("/work-requests/:id/decline", requireRole("OWNER", "ADMIN", "MANAGER"), requirePositiveIntParam("id"), asyncApi(cmms.declineWorkRequest));
router.post("/work-requests/:id/convert", requireRole("OWNER", "ADMIN", "MANAGER"), requirePositiveIntParam("id"), asyncApi(cmms.convertWorkRequest));

router.get("/pm-plans", asyncApi(cmms.listPmPlans));
router.post("/pm-plans", requireRole("OWNER", "ADMIN", "MANAGER"), asyncApi(cmms.createPmPlan));
router.get("/pm-plans/:id", requirePositiveIntParam("id"), asyncApi(cmms.getPmPlan));
router.put("/pm-plans/:id", requireRole("OWNER", "ADMIN", "MANAGER"), requirePositiveIntParam("id"), asyncApi(cmms.updatePmPlan));
router.post("/pm-plans/:id/generate", requireRole("OWNER", "ADMIN", "MANAGER"), requirePositiveIntParam("id"), asyncApi(cmms.generatePmPlan));

router.get("/parts", asyncApi(cmms.listParts));
router.post("/parts", requireRole("OWNER", "ADMIN", "MANAGER"), asyncApi(cmms.createPart));
router.get("/parts/:id", requirePositiveIntParam("id"), asyncApi(cmms.getPart));
router.put("/parts/:id", requireRole("OWNER", "ADMIN", "MANAGER"), requirePositiveIntParam("id"), asyncApi(cmms.updatePart));
router.post("/parts/:id/receive", requireRole("OWNER", "ADMIN", "MANAGER", "TECH"), requirePositiveIntParam("id"), asyncApi(cmms.receivePart));
router.post("/parts/:id/adjust", requireRole("OWNER", "ADMIN", "MANAGER"), requirePositiveIntParam("id"), asyncApi(cmms.adjustPart));

module.exports = router;
