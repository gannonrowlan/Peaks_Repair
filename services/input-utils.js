const { ValidationError } = require("../utils/errors");

function asTrimmedString(value) {
  return String(value ?? "").trim();
}

function normalizeOptionalString(value, maxLength) {
  const stringValue = asTrimmedString(value);
  if (!stringValue) return null;
  if (maxLength && stringValue.length > maxLength) {
    throw new ValidationError(`Value must be ${maxLength} characters or fewer.`);
  }
  return stringValue;
}

function normalizeRequiredString(value, fieldLabel, maxLength, minLength = 1) {
  const stringValue = asTrimmedString(value);
  if (!stringValue || stringValue.length < minLength) {
    throw new ValidationError(`${fieldLabel} is required.`);
  }
  if (maxLength && stringValue.length > maxLength) {
    throw new ValidationError(`${fieldLabel} must be ${maxLength} characters or fewer.`);
  }
  return stringValue;
}

function normalizeEmail(value, { required = false } = {}) {
  const email = asTrimmedString(value).toLowerCase();
  if (!email) {
    if (required) throw new ValidationError("Email is required.");
    return null;
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ValidationError("Please enter a valid email address.");
  }

  return email;
}

function parsePositiveInt(value, fieldLabel = "Value") {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ValidationError(`${fieldLabel} is invalid.`);
  }
  return parsed;
}

function parseNullablePositiveInt(value, fieldLabel = "Value") {
  if (value === undefined || value === null || value === "") return null;
  return parsePositiveInt(value, fieldLabel);
}

function parseDecimal(value, fieldLabel, { required = false, min = null } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) throw new ValidationError(`${fieldLabel} is required.`);
    return null;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new ValidationError(`${fieldLabel} must be a valid number.`);
  }

  if (min !== null && parsed < min) {
    throw new ValidationError(`${fieldLabel} must be at least ${min}.`);
  }

  return parsed;
}

function parseWholeNumber(value, fieldLabel, { required = false, min = 1 } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) throw new ValidationError(`${fieldLabel} is required.`);
    return null;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min) {
    throw new ValidationError(`${fieldLabel} must be a whole number.`);
  }

  return parsed;
}

function parseDateOnly(value, fieldLabel, { required = false } = {}) {
  const raw = asTrimmedString(value);
  if (!raw) {
    if (required) throw new ValidationError(`${fieldLabel} is required.`);
    return null;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw new ValidationError(`${fieldLabel} must be a valid date.`);
  }

  return raw;
}

function parseDateTime(value, fieldLabel, { required = false } = {}) {
  const raw = asTrimmedString(value);
  if (!raw) {
    if (required) throw new ValidationError(`${fieldLabel} is required.`);
    return null;
  }

  const normalized = raw.replace("T", " ");
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError(`${fieldLabel} must be a valid date/time.`);
  }

  return normalized.length === 16 ? `${normalized}:00` : normalized;
}

function parseBoolean(value) {
  return value === true || value === "true" || value === "1" || value === "on";
}

function ensureEnum(value, allowedValues, fieldLabel, fallback = null) {
  const normalized = asTrimmedString(value).toUpperCase();
  if (!normalized) {
    if (fallback !== null) return fallback;
    throw new ValidationError(`${fieldLabel} is required.`);
  }

  if (!allowedValues.has(normalized)) {
    throw new ValidationError(`${fieldLabel} is invalid.`);
  }

  return normalized;
}

function escapeLike(value) {
  return String(value || "").replace(/[\\%_]/g, "\\$&");
}

module.exports = {
  asTrimmedString,
  normalizeOptionalString,
  normalizeRequiredString,
  normalizeEmail,
  parsePositiveInt,
  parseNullablePositiveInt,
  parseDecimal,
  parseWholeNumber,
  parseDateOnly,
  parseDateTime,
  parseBoolean,
  ensureEnum,
  escapeLike,
};
