const express = require("express");
const router = express.Router();

const { requireAuth } = require("../middleware/auth");
const { asyncHandler } = require("../middleware/async-handler");
const account = require("../controllers/account.controller");

router.use(requireAuth);

router.get("/change-password", asyncHandler(account.getChangePassword));
router.post("/change-password", asyncHandler(account.postChangePassword));

module.exports = router;
