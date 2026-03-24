const express = require("express");
const router = express.Router();

const pmPlans = require("../controllers/pm-plans.controller");
const { asyncHandler } = require("../middleware/async-handler");
const { requireAuth, requireRole } = require("../middleware/auth");
const { requirePositiveIntParam } = require("../middleware/validate");

router.use(requireAuth);

router.get("/", asyncHandler(pmPlans.list));
router.get("/new", requireRole("OWNER", "ADMIN", "MANAGER"), asyncHandler(pmPlans.getNew));
router.post("/", requireRole("OWNER", "ADMIN", "MANAGER"), asyncHandler(pmPlans.postNew));
router.get("/:id", requirePositiveIntParam("id"), asyncHandler(pmPlans.detail));
router.get(
  "/:id/edit",
  requireRole("OWNER", "ADMIN", "MANAGER"),
  requirePositiveIntParam("id"),
  asyncHandler(pmPlans.getEdit)
);
router.post(
  "/:id",
  requireRole("OWNER", "ADMIN", "MANAGER"),
  requirePositiveIntParam("id"),
  asyncHandler(pmPlans.postEdit)
);
router.post(
  "/:id/generate",
  requireRole("OWNER", "ADMIN", "MANAGER"),
  requirePositiveIntParam("id"),
  asyncHandler(pmPlans.generateNow)
);

module.exports = router;
