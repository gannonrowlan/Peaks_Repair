const express = require("express");
const router = express.Router();

const vendors = require("../controllers/vendors.controller");
const { asyncHandler } = require("../middleware/async-handler");
const { requireAuth, requireRole } = require("../middleware/auth");
const { requirePositiveIntParam } = require("../middleware/validate");

router.use(requireAuth, requireRole("OWNER", "ADMIN", "MANAGER"));

router.get("/", asyncHandler(vendors.list));
router.get("/new", asyncHandler(vendors.getNew));
router.post("/", asyncHandler(vendors.postNew));
router.get("/:id", requirePositiveIntParam("id"), asyncHandler(vendors.detail));
router.get("/:id/edit", requirePositiveIntParam("id"), asyncHandler(vendors.getEdit));
router.post("/:id", requirePositiveIntParam("id"), asyncHandler(vendors.postEdit));
router.post("/:id/delete", requirePositiveIntParam("id"), asyncHandler(vendors.delete));

module.exports = router;
