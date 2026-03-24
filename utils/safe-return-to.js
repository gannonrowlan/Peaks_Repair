const DEFAULT_RETURN_TO = "/tickets";

function safeReturnTo(raw, fallback = DEFAULT_RETURN_TO) {
  if (!raw) return fallback;

  const value = String(raw).trim();

  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  if (value.includes("\\") || /[\u0000-\u001F\u007F]/.test(value)) return fallback;
  if (value.startsWith("/login") || value.startsWith("/logout")) return fallback;

  return value;
}

module.exports = { safeReturnTo, DEFAULT_RETURN_TO };