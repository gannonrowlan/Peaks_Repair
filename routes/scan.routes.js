const express = require("express");
const router = express.Router();

const assets = require("../controllers/assets.controller");
const { asyncHandler } = require("../middleware/async-handler");
const { requireAuth } = require("../middleware/auth");

router.use(requireAuth);

router.get("/assets/:qrCode", asyncHandler(assets.scanRedirect));

module.exports = router;
