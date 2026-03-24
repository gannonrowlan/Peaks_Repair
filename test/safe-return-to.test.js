const test = require('node:test');
const assert = require('node:assert/strict');

const { safeReturnTo } = require('../utils/safe-return-to');

test('allows normal in-app paths', () => {
  assert.equal(safeReturnTo('/tickets/123'), '/tickets/123');
  assert.equal(safeReturnTo('/tickets?view=done'), '/tickets?view=done');
});

test('falls back for external and malformed targets', () => {
  assert.equal(safeReturnTo('https://evil.example'), '/tickets');
  assert.equal(safeReturnTo('//evil.example'), '/tickets');
  assert.equal(safeReturnTo('\\\\evil.example'), '/tickets');
  assert.equal(safeReturnTo('/\\evil.example'), '/tickets');
});

test('falls back for auth loop targets', () => {
  assert.equal(safeReturnTo('/login'), '/tickets');
  assert.equal(safeReturnTo('/logout'), '/tickets');
});

test('falls back for empty or control-char values', () => {
  assert.equal(safeReturnTo(''), '/tickets');
  assert.equal(safeReturnTo(null), '/tickets');
  assert.equal(safeReturnTo('/tickets\nfoo'), '/tickets');
});