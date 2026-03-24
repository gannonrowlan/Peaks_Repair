const express = require("express");
const router = express.Router();

const assets = require("../controllers/assets.controller");
const { asyncHandler } = require("../middleware/async-handler");
const { requireAuth } = require("../middleware/auth");
const { requirePositiveIntParam } = require("../middleware/validate");

router.use(requireAuth);

router.get("/", asyncHandler(assets.list));
router.get("/new", asyncHandler(assets.getNew));
router.post("/", asyncHandler(assets.postNew));
router.get("/scan/:qrCode", asyncHandler(assets.scanRedirect));
router.get("/:id", requirePositiveIntParam("id"), asyncHandler(assets.detail));
router.get("/:id/edit", requirePositiveIntParam("id"), asyncHandler(assets.getEdit));
router.post("/:id", requirePositiveIntParam("id"), asyncHandler(assets.postEdit));
router.get("/:id/label", requirePositiveIntParam("id"), asyncHandler(assets.printLabel));

module.exports = router;
