const express = require("express");
const router = express.Router();

const auth = require("../controllers/auth.controller");
const { requireAuth } = require("../middleware/auth");
const { asyncHandler } = require("../middleware/async-handler");

router.get("/login", asyncHandler(auth.getLogin));
router.post("/login", asyncHandler(auth.postLogin));
router.post("/logout", requireAuth, asyncHandler(auth.postLogout));

module.exports = router;
