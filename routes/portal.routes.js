const express = require("express");
const router = express.Router();

const workRequests = require("../controllers/work-requests.controller");
const { asyncHandler } = require("../middleware/async-handler");
const { requirePositiveIntParam } = require("../middleware/validate");

router.get(
  "/:orgId/request",
  requirePositiveIntParam("orgId"),
  asyncHandler(workRequests.getPortalForm)
);
router.post(
  "/:orgId/request",
  requirePositiveIntParam("orgId"),
  asyncHandler(workRequests.postPortalForm)
);
router.get(
  "/:orgId/request/thanks",
  requirePositiveIntParam("orgId"),
  asyncHandler(workRequests.portalThanks)
);

module.exports = router;
