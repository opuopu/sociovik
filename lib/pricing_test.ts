// @ts-nocheck -- runs under Deno: deno test --sloppy-imports lib/pricing_test.ts
import assert from 'node:assert/strict';
import {
  DEFAULT_PLAN_LIMITS, checkServerPrice, formatLimit, formatRupees, isLockedPublishMessage, isPlanRequiredError,
  parsePlanAccess, parsePlanLimits, planDisplayName, priceView, trialDaysText,
} from './pricing.ts';

const [essential, professional, agency] = DEFAULT_PLAN_LIMITS;

Deno.test('monthly prices and charges match ADR-014', () => {
  const rows = [
    [essential, 159900, 28782, 188682],
    [professional, 399900, 71982, 471882],
    [agency, 859900, 154782, 1014682],
  ];
  for (const [limits, base, gst, total] of rows) {
    assert.deepEqual(priceView(limits, 'monthly'), { perMonth: base, billed: base, gst, total });
  }
});

Deno.test('yearly prices: per month, billed yearly and charge', () => {
  assert.deepEqual(priceView(essential, 'yearly'), { perMonth: 127900, billed: 1534800, gst: 276264, total: 1811064 });
  assert.deepEqual(priceView(professional, 'yearly'), { perMonth: 319900, billed: 3838800, gst: 690984, total: 4529784 });
  assert.deepEqual(priceView(agency, 'yearly'), { perMonth: 687900, billed: 8254800, gst: 1485864, total: 9740664 });
});

Deno.test('formatRupees shows whole rupees or two decimals', () => {
  assert.equal(formatRupees(159900), '₹1,599');
  assert.equal(formatRupees(8254800), '₹82,548');
  assert.equal(formatRupees(188682), '₹1,886.82');
  assert.equal(formatRupees(9740664), '₹97,406.64');
  assert.equal(formatRupees(28750), '₹287.50');
  assert.throws(() => formatRupees(10.5));
});

Deno.test('checkServerPrice accepts only the price on screen', () => {
  const ok = { amount: 188682, baseAmount: 159900, gstAmount: 28782, interval: 'monthly', currency: 'INR' };
  assert.deepEqual(checkServerPrice(ok, 159900, 'monthly'), { amount: 188682, baseAmount: 159900, gstAmount: 28782, interval: 'monthly' });
  assert.equal(checkServerPrice({ ...ok, interval: 'yearly' }, 159900, 'monthly'), null);
  assert.equal(checkServerPrice({ ...ok, currency: 'USD' }, 159900, 'monthly'), null);
  assert.equal(checkServerPrice({ ...ok, amount: 188683 }, 159900, 'monthly'), null);
  assert.equal(checkServerPrice({ ...ok, baseAmount: 99900, gstAmount: 88782 }, 159900, 'monthly'), null);
  assert.equal(checkServerPrice({ ...ok, gstAmount: 28782.5, amount: 188682.5 }, 159900, 'monthly'), null);
  assert.equal(checkServerPrice(null, 159900, 'monthly'), null);
});

Deno.test('parsePlanLimits keeps valid rows in plan order and falls back otherwise', () => {
  const reversed = [...DEFAULT_PLAN_LIMITS].reverse();
  assert.deepEqual(parsePlanLimits(reversed).map((r) => r.plan_key), ['essential', 'premium', 'ultimate']);
  assert.equal(parsePlanLimits(null), DEFAULT_PLAN_LIMITS);
  assert.equal(parsePlanLimits(DEFAULT_PLAN_LIMITS.slice(0, 2)), DEFAULT_PLAN_LIMITS);
  assert.equal(parsePlanLimits([{ ...essential, monthly_price_paise: '1599' }, professional, agency]), DEFAULT_PLAN_LIMITS);
});

Deno.test('formatLimit and names', () => {
  assert.equal(formatLimit(null), 'Unlimited');
  assert.equal(formatLimit(2000), '2,000');
  assert.equal(formatLimit(300, 'gb'), '300 GB');
  assert.equal(formatLimit(24, 'months'), '24 months');
  assert.equal(planDisplayName('premium'), 'Professional');
  assert.equal(planDisplayName('ultimate'), 'Agency');
  assert.equal(planDisplayName('free'), 'No plan');
  assert.equal(trialDaysText(1), '1 day left');
  assert.equal(trialDaysText(9), '9 days left');
});

Deno.test('parsePlanAccess reads both shapes', () => {
  assert.deepEqual(parsePlanAccess({ state: 'trial', plan: 'premium', trial_ends_at: '2027-01-05T00:00:00Z', trial_days_left: 9, can_publish: true, can_use_ai: true }), {
    state: 'trial', plan: 'premium', trialEndsAt: '2027-01-05T00:00:00Z', trialDaysLeft: 9, canPublish: true, canUseAi: true,
  });
  assert.deepEqual(parsePlanAccess({ state: 'locked', plan: null, trialEndsAt: null, trialDaysLeft: 0, canPublish: false, canUseAi: false })?.state, 'locked');
  assert.equal(parsePlanAccess({ state: 'paid', trial_days_left: 4 })?.trialDaysLeft, 0);
  assert.equal(parsePlanAccess({ state: 'other' }), null);
  assert.equal(parsePlanAccess(null), null);
});

Deno.test('plan-required and locked publish errors', () => {
  assert.equal(isPlanRequiredError({ code: 'PLAN_REQUIRED' }), true);
  assert.equal(isPlanRequiredError({ code: 'INSUFFICIENT_TOKENS' }), false);
  assert.equal(isPlanRequiredError(null), false);
  assert.equal(isLockedPublishMessage('The free trial of this workspace has ended. Choose a plan to publish again.'), true);
  assert.equal(isLockedPublishMessage('Token expired'), false);
});
