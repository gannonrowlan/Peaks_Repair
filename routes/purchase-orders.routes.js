const express = require("express");
const router = express.Router();

const purchaseOrders = require("../controllers/purchase-orders.controller");
const { asyncHandler } = require("../middleware/async-handler");
const { requireAuth, requireRole } = require("../middleware/auth");
const { requirePositiveIntParam } = require("../middleware/validate");

router.use(requireAuth, requireRole("OWNER", "ADMIN", "MANAGER"));

router.get("/", asyncHandler(purchaseOrders.list));
router.get("/new", asyncHandler(purchaseOrders.getNew));
router.post("/", asyncHandler(purchaseOrders.postNew));
router.get("/:id", requirePositiveIntParam("id"), asyncHandler(purchaseOrders.detail));
router.get("/:id/edit", requirePositiveIntParam("id"), asyncHandler(purchaseOrders.getEdit));
router.post("/:id", requirePositiveIntParam("id"), asyncHandler(purchaseOrders.postEdit));
router.post("/:id/items", requirePositiveIntParam("id"), asyncHandler(purchaseOrders.addItem));
router.post("/:id/receive", requirePositiveIntParam("id"), asyncHandler(purchaseOrders.receive));

module.exports = router;
