function getPublicBaseUrl(req) {
  const configured = String(process.env.APP_PUBLIC_BASE_URL || "").trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }

  const protocol = req.protocol || "http";
  const host = req.get("host");

  return `${protocol}://${host}`;
}

function buildAbsoluteUrl(req, pathname) {
  const base = getPublicBaseUrl(req);
  const path = String(pathname || "").startsWith("/")
    ? String(pathname)
    : `/${String(pathname || "")}`;

  return `${base}${path}`;
}

module.exports = {
  getPublicBaseUrl,
  buildAbsoluteUrl,
};
