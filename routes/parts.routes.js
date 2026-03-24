const express = require("express");
const router = express.Router();

const parts = require("../controllers/parts.controller");
const { asyncHandler } = require("../middleware/async-handler");
const { requireAuth, requireRole } = require("../middleware/auth");
const { requirePositiveIntParam } = require("../middleware/validate");

router.use(requireAuth);

router.get("/", asyncHandler(parts.list));
router.get("/new", requireRole("OWNER", "ADMIN", "MANAGER"), asyncHandler(parts.getNew));
router.post("/", requireRole("OWNER", "ADMIN", "MANAGER"), asyncHandler(parts.postNew));
router.get("/:id", requirePositiveIntParam("id"), asyncHandler(parts.detail));
router.get(
  "/:id/edit",
  requireRole("OWNER", "ADMIN", "MANAGER"),
  requirePositiveIntParam("id"),
  asyncHandler(parts.getEdit)
);
router.post(
  "/:id",
  requireRole("OWNER", "ADMIN", "MANAGER"),
  requirePositiveIntParam("id"),
  asyncHandler(parts.postEdit)
);
router.post(
  "/:id/receive",
  requireRole("OWNER", "ADMIN", "MANAGER", "TECH"),
  requirePositiveIntParam("id"),
  asyncHandler(parts.receiveStock)
);
router.post(
  "/:id/adjust",
  requireRole("OWNER", "ADMIN", "MANAGER"),
  requirePositiveIntParam("id"),
  asyncHandler(parts.adjustInventory)
);

module.exports = router;
