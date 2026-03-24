const express = require("express");
const router = express.Router();

const reports = require("../controllers/reports.controller");
const { asyncHandler } = require("../middleware/async-handler");
const { requireAuth, requireRole } = require("../middleware/auth");

router.use(requireAuth, requireRole("OWNER", "ADMIN", "MANAGER"));

router.get("/", asyncHandler(reports.dashboard));

module.exports = router;
