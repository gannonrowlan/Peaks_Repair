// db/pool.js
const mysql = require("mysql2/promise");
require("dotenv").config();

function requireEnv(name) {
  const v = process.env[name];
  if (!v) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return v;
}

function parseNumberEnv(name, fallback) {
  const raw = process.env[name];
  if (raw == null || raw === "") return fallback;

  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid numeric env var: ${name}=${raw}`);
  }

  return parsed;
}

function parseBooleanEnv(name, fallback = false) {
  const raw = process.env[name];
  if (raw == null || raw === "") return fallback;

  const normalized = String(raw).trim().toLowerCase();
  if (["1", "true", "yes", "y", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "n", "off"].includes(normalized)) return false;

  throw new Error(`Invalid boolean env var: ${name}=${raw}`);
}

const DB_HOST = requireEnv("DB_HOST");
const DB_USER = requireEnv("DB_USER");
const DB_PASSWORD = process.env.DB_PASSWORD || ""; // allow blank locally
const DB_NAME = requireEnv("DB_NAME");
const DB_PORT = parseNumberEnv("DB_PORT", 3306);
const DB_POOL_LIMIT = parseNumberEnv("DB_POOL_LIMIT", 10);

// SSL options (useful for managed DBs)
const DB_SSL = parseBooleanEnv("DB_SSL", false);
const DB_SSL_REJECT = parseBooleanEnv("DB_SSL_REJECT_UNAUTHORIZED", true);

const pool = mysql.createPool({
  host: DB_HOST,
  user: DB_USER,
  password: DB_PASSWORD,
  database: DB_NAME,
  port: DB_PORT,

  waitForConnections: true,
  connectionLimit: DB_POOL_LIMIT,
  queueLimit: 0,

  namedPlaceholders: true,
  decimalNumbers: true,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,

  timezone: "Z",

  ssl: DB_SSL ? { rejectUnauthorized: DB_SSL_REJECT } : undefined
});

module.exports = pool;