const express = require("express");
const router = express.Router();

const { requireAuth, requireRole } = require("../middleware/auth");
const { requirePositiveIntParam } = require("../middleware/validate");
const { asyncHandler } = require("../middleware/async-handler");
const tickets = require("../controllers/tickets.controller");
const parts = require("../controllers/parts.controller");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const csrf = require("csurf");

const csrfProtection = csrf();

const uploadDir = path.resolve(process.env.UPLOAD_DIR || "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

const maxMb = Number(process.env.UPLOAD_MAX_MB || 20);
const MAX_BYTES = Math.max(1, maxMb) * 1024 * 1024;

const ALLOWED_EXT = new Set([
  ".pdf",
  ".png", ".jpg", ".jpeg", ".gif", ".webp",
  ".txt", ".csv",
  ".doc", ".docx",
  ".xls", ".xlsx",
  ".ppt", ".pptx",
]);

const ALLOWED_MIME = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "text/plain",
  "text/csv",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

function fileFilter(req, file, cb) {
  const ext = path.extname(file.originalname || "").toLowerCase();
  const mime = String(file.mimetype || "").toLowerCase();

  if (!ALLOWED_EXT.has(ext)) return cb(new Error("INVALID_FILE_TYPE"));

  if (mime && !ALLOWED_MIME.has(mime)) {
    const imageExt = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp"]);
    if (!(mime.startsWith("image/") && imageExt.has(ext))) return cb(new Error("INVALID_FILE_TYPE"));
  }

  return cb(null, true);
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_BYTES },
  fileFilter,
});

function attachmentUpload(req, res, next) {
  upload.single("file")(req, res, (err) => {
    if (!err) return next();

    try {
      if (req.file?.path) fs.unlink(req.file.path, () => {});
    } catch (_) {}

    let code = "upload_failed";
    if (err.code === "LIMIT_FILE_SIZE") code = "file_too_large";
    if (err.message === "INVALID_FILE_TYPE") code = "invalid_type";

    return res.redirect(`/tickets/${req.params.id}?uploadError=${code}`);
  });
}

router.use(requireAuth);

router.get("/", asyncHandler(tickets.list));
router.get("/new", asyncHandler(tickets.getNew));
router.post("/", asyncHandler(tickets.postNew));
router.post("/bulk-delete", requireRole("OWNER"), asyncHandler(tickets.bulkDeleteTickets));

router.get("/:id", requirePositiveIntParam("id"), asyncHandler(tickets.detail));
router.post("/:id/update", requirePositiveIntParam("id"), asyncHandler(tickets.updateMeta));
router.post("/:id/delete", requireRole("OWNER"), requirePositiveIntParam("id"), asyncHandler(tickets.deleteTicket));

router.post("/:id/notes", requirePositiveIntParam("id"), asyncHandler(tickets.addNote));
router.post("/:id/parts", requirePositiveIntParam("id"), asyncHandler(tickets.addPart));
router.post(
  "/:ticketId/inventory-parts",
  requirePositiveIntParam("ticketId"),
  asyncHandler(parts.useOnTicket)
);
router.post("/:id/archive-done", requirePositiveIntParam("id"), asyncHandler(tickets.archiveDone));
router.post("/:id/unarchive-done", requirePositiveIntParam("id"), asyncHandler(tickets.unarchiveDone));

router.post(
  "/:id/attachments",
  requirePositiveIntParam("id"),
  attachmentUpload,
  csrfProtection,
  asyncHandler(tickets.addAttachment)
);

router.get(
  "/:ticketId/attachments/:attachmentId/download",
  requirePositiveIntParam("ticketId"),
  requirePositiveIntParam("attachmentId"),
  asyncHandler(tickets.downloadAttachment)
);

module.exports = router;
