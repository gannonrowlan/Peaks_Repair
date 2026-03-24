const express = require("express");
const router = express.Router();

const workRequests = require("../controllers/work-requests.controller");
const { asyncHandler } = require("../middleware/async-handler");
const { requireAuth, requireRole } = require("../middleware/auth");
const { requirePositiveIntParam } = require("../middleware/validate");

router.use(requireAuth);

router.get("/", asyncHandler(workRequests.list));
router.get("/new", asyncHandler(workRequests.getNew));
router.post("/", asyncHandler(workRequests.postNew));
router.get("/:id", requirePositiveIntParam("id"), asyncHandler(workRequests.detail));
router.post(
  "/:id/approve",
  requireRole("OWNER", "ADMIN", "MANAGER"),
  requirePositiveIntParam("id"),
  asyncHandler(workRequests.approve)
);
router.post(
  "/:id/decline",
  requireRole("OWNER", "ADMIN", "MANAGER"),
  requirePositiveIntParam("id"),
  asyncHandler(workRequests.decline)
);
router.post(
  "/:id/convert",
  requireRole("OWNER", "ADMIN", "MANAGER"),
  requirePositiveIntParam("id"),
  asyncHandler(workRequests.convert)
);

module.exports = router;
