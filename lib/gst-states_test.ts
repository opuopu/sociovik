// @ts-nocheck -- runs under Deno: deno test --sloppy-imports lib/gst-states_test.ts
import assert from 'node:assert/strict';
import { GST_STATES, GSTIN_RE, gstStateCode, normaliseGstin, stateFromGstin, validateBuyerTax } from './gst-states.ts';

Deno.test('state list: unique codes and names, two-digit codes', () => {
  assert.equal(new Set(GST_STATES.map((s) => s.code)).size, GST_STATES.length);
  assert.equal(new Set(GST_STATES.map((s) => s.name)).size, GST_STATES.length);
  for (const s of GST_STATES) assert.match(s.code, /^\d{2}$/);
  assert.equal(gstStateCode('Haryana'), '06');
  assert.equal(gstStateCode('Delhi'), '07');
  assert.equal(gstStateCode('haryana'), null);
  assert.equal(gstStateCode('Narnia'), null);
});

Deno.test('GSTIN: pattern, normalising and state from code', () => {
  assert.ok(GSTIN_RE.test('06AAICE2238D1Z0'));
  assert.ok(!GSTIN_RE.test('06aaice2238d1z0'));
  assert.ok(!GSTIN_RE.test('06AAICE2238D0Z0')); // 13th character may not be 0
  assert.ok(!GSTIN_RE.test('06AAICE2238D1X0')); // 14th must be Z
  assert.ok(!GSTIN_RE.test('06AAICE2238D1Z'));
  assert.equal(normaliseGstin(' 06aaice 2238d1z0 '), '06AAICE2238D1Z0');
  assert.equal(stateFromGstin('06AAICE2238D1Z0'), 'Haryana');
  assert.equal(stateFromGstin('99AAICE2238D1Z0'), null);
});

Deno.test('validateBuyerTax: same rules as the database', () => {
  assert.deepEqual(validateBuyerTax('', ''), { ok: true, state: null, gstin: null });
  assert.deepEqual(validateBuyerTax('Delhi', ''), { ok: true, state: 'Delhi', gstin: null });
  // GSTIN sets the state.
  assert.deepEqual(validateBuyerTax('', '06aaice2238d1z0'), { ok: true, state: 'Haryana', gstin: '06AAICE2238D1Z0' });
  assert.deepEqual(validateBuyerTax('Haryana', '06AAICE2238D1Z0'), { ok: true, state: 'Haryana', gstin: '06AAICE2238D1Z0' });
  // Mismatch, bad state, bad pattern, unknown code.
  assert.equal(validateBuyerTax('Delhi', '06AAICE2238D1Z0').ok, false);
  assert.equal(validateBuyerTax('Narnia', '').ok, false);
  assert.equal(validateBuyerTax('', '06AAICE2238D1Z').ok, false);
  assert.equal(validateBuyerTax('', '99AAICE2238D1Z0').ok, false);
  assert.equal(validateBuyerTax('', "06AAICE2238D1Z0' OR 1=1").ok, false);
});
