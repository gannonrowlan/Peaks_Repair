const express = require("express");
const router = express.Router();

const { requireAuth, requireRole } = require("../middleware/auth");
const { requirePositiveIntParam } = require("../middleware/validate");
const { asyncHandler } = require("../middleware/async-handler");
const admin = require("../controllers/admin.controller");

const ADMIN_ROLES = ["OWNER", "ADMIN", "MANAGER"];

router.use(requireAuth, requireRole(...ADMIN_ROLES));

router.get("/users", asyncHandler(admin.listUsers));
router.get("/users/new", asyncHandler(admin.getNewUser));
router.post("/users", asyncHandler(admin.postNewUser));
router.post("/users/:id/toggle", requirePositiveIntParam("id"), asyncHandler(admin.toggleActive));

module.exports = router;

