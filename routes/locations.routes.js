const express = require("express");
const router = express.Router();

const locations = require("../controllers/locations.controller");
const { asyncHandler } = require("../middleware/async-handler");
const { requireAuth } = require("../middleware/auth");
const { requirePositiveIntParam } = require("../middleware/validate");

router.use(requireAuth);

router.get("/", asyncHandler(locations.list));
router.get("/new", asyncHandler(locations.getNew));
router.post("/", asyncHandler(locations.postNew));
router.get("/:id", requirePositiveIntParam("id"), asyncHandler(locations.detail));
router.get("/:id/edit", requirePositiveIntParam("id"), asyncHandler(locations.getEdit));
router.post("/:id", requirePositiveIntParam("id"), asyncHandler(locations.postEdit));

module.exports = router;
