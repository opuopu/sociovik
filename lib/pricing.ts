// Plans, prices and plan access shown in the app (ADR-014, ADR-036).
// Prices include 18% GST, in paise, and match PLAN_BASE_PRICES in
// supabase/functions/_shared/payments.ts and the plan_limits table. Charging uses only the server.
import { splitInclusiveGst } from './gst';

export type PaidPlan = 'essential' | 'premium' | 'ultimate';
export type BillingInterval = 'monthly' | 'yearly';

export const PAID_PLANS: PaidPlan[] = ['essential', 'premium', 'ultimate'];
export const TRIAL_DAYS = 14;
export const YEARLY_SAVING = 'Save 20%';
export const TRIAL_CTA = 'Start Free Trial';
export const TRIAL_NOTE = `${TRIAL_DAYS}-day free trial. No credit card required.`;

/** Customer-facing names. The keys stay as they are in the database. */
export const PLAN_NAMES: Record<PaidPlan, string> = {
  essential: 'Essential',
  premium: 'Professional',
  ultimate: 'Agency',
};

export function isPaidPlan(plan: unknown): plan is PaidPlan {
  return typeof plan === 'string' && (PAID_PLANS as string[]).includes(plan);
}

/** Name for any stored plan key. `free` means no paid plan. */
export function planDisplayName(plan: string | null | undefined): string {
  return isPaidPlan(plan) ? PLAN_NAMES[plan] : 'No plan';
}

/** One row of plan_limits. NULL in a limit means unlimited. */
export interface PlanLimits {
  plan_key: PaidPlan;
  display_name: string;
  sort_order: number;
  monthly_price_paise: number;
  yearly_price_paise: number;
  social_accounts: number | null;
  team_members: number | null;
  workspaces: number | null;
  reviewer_seats: number | null;
  monthly_ai_tokens: number;
  ai_token_bank_cap: number;
  storage_gb: number | null;
  brand_kits: number | null;
  rss_feeds: number | null;
  bulk_schedule_batch: number | null;
  analytics_retention_months: number | null;
}

/** Same values as the migration, used until plan_limits has been read (and if it cannot be). */
export const DEFAULT_PLAN_LIMITS: PlanLimits[] = [
  {
    plan_key: 'essential', display_name: 'Essential', sort_order: 1, monthly_price_paise: 159900, yearly_price_paise: 1534800,
    social_accounts: 10, team_members: 1, workspaces: 2, reviewer_seats: 0, monthly_ai_tokens: 10000, ai_token_bank_cap: 30000,
    storage_gb: 20, brand_kits: 2, rss_feeds: 10, bulk_schedule_batch: 100, analytics_retention_months: 6,
  },
  {
    plan_key: 'premium', display_name: 'Professional', sort_order: 2, monthly_price_paise: 399900, yearly_price_paise: 3838800,
    social_accounts: 30, team_members: 5, workspaces: 10, reviewer_seats: 10, monthly_ai_tokens: 30000, ai_token_bank_cap: 90000,
    storage_gb: 100, brand_kits: 10, rss_feeds: 25, bulk_schedule_batch: 500, analytics_retention_months: 12,
  },
  {
    plan_key: 'ultimate', display_name: 'Agency', sort_order: 3, monthly_price_paise: 859900, yearly_price_paise: 8254800,
    social_accounts: 100, team_members: 10, workspaces: null, reviewer_seats: null, monthly_ai_tokens: 90000, ai_token_bank_cap: 270000,
    storage_gb: 300, brand_kits: null, rss_feeds: 100, bulk_schedule_batch: 2000, analytics_retention_months: 24,
  },
];

const LIMIT_KEYS = [
  'social_accounts', 'team_members', 'workspaces', 'reviewer_seats', 'storage_gb', 'brand_kits', 'rss_feeds',
  'bulk_schedule_batch', 'analytics_retention_months',
] as const;

function isLimit(v: unknown): v is number | null {
  return v === null || (Number.isSafeInteger(v) && (v as number) >= 0);
}

function isPrice(v: unknown): v is number {
  return Number.isSafeInteger(v) && (v as number) > 0;
}

/** Checks rows read from plan_limits. Returns the defaults unless all three plans are present and valid. */
export function parsePlanLimits(rows: unknown): PlanLimits[] {
  if (!Array.isArray(rows)) return DEFAULT_PLAN_LIMITS;
  const valid = rows.filter((r): r is PlanLimits =>
    typeof r === 'object' && r !== null && isPaidPlan(r.plan_key) && typeof r.display_name === 'string'
    && isPrice(r.monthly_price_paise) && isPrice(r.yearly_price_paise)
    && Number.isSafeInteger(r.monthly_ai_tokens) && Number.isSafeInteger(r.ai_token_bank_cap)
    && LIMIT_KEYS.every((k) => isLimit(r[k])));
  if (PAID_PLANS.some((p) => !valid.some((r) => r.plan_key === p))) return DEFAULT_PLAN_LIMITS;
  return PAID_PLANS.map((p) => valid.find((r) => r.plan_key === p)!);
}

/** Rupees from paise: whole rupees when there are no paise, else two decimals. 159900 -> "₹1,599". */
export function formatRupees(paise: number): string {
  if (!Number.isSafeInteger(paise)) throw new Error('Amount must be a whole number of paise');
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', minimumFractionDigits: paise % 100 === 0 ? 0 : 2, maximumFractionDigits: 2,
  }).format(paise / 100);
}

export interface PriceView {
  /** Price per month, GST included: the monthly price, or the yearly bill divided by 12. */
  perMonth: number;
  /** What one bill is, GST included: one month or one year. */
  billed: number;
  /** GST already inside one bill, from splitInclusiveGst. */
  gst: number;
  /** What is charged for one bill. Always equal to billed: GST is never added on top. */
  total: number;
}

/** Display price of a plan for an interval. All amounts in paise. */
export function priceView(limits: Pick<PlanLimits, 'monthly_price_paise' | 'yearly_price_paise'>, interval: BillingInterval): PriceView {
  const billed = interval === 'yearly' ? limits.yearly_price_paise : limits.monthly_price_paise;
  // Yearly bills are 12 times a whole-rupee monthly figure (ADR-014), so this division is exact.
  const perMonth = interval === 'yearly' ? Math.round(billed / 12) : billed;
  const { gst } = splitInclusiveGst(billed);
  return { perMonth, billed, gst, total: billed };
}

/** One limit for the comparison table. */
export function formatLimit(value: number | null, unit: 'count' | 'gb' | 'months' = 'count'): string {
  if (value === null) return 'Unlimited';
  const n = value.toLocaleString('en-IN');
  if (unit === 'gb') return `${n} GB`;
  if (unit === 'months') return `${n} months`;
  return n;
}

export const COMPARISON_ROWS: { label: string; value: (l: PlanLimits) => string }[] = [
  { label: 'Social accounts', value: (l) => formatLimit(l.social_accounts) },
  { label: 'Team members', value: (l) => formatLimit(l.team_members) },
  { label: 'Workspaces', value: (l) => formatLimit(l.workspaces) },
  { label: 'Client reviewer seats', value: (l) => (l.reviewer_seats === 0 ? 'None' : formatLimit(l.reviewer_seats)) },
  { label: 'AI tokens per month', value: (l) => formatLimit(l.monthly_ai_tokens) },
  { label: 'AI token bank', value: (l) => formatLimit(l.ai_token_bank_cap) },
  { label: 'Storage', value: (l) => formatLimit(l.storage_gb, 'gb') },
  { label: 'Brand kits', value: (l) => formatLimit(l.brand_kits) },
  { label: 'RSS feeds', value: (l) => formatLimit(l.rss_feeds) },
  { label: 'Bulk scheduling per batch', value: (l) => formatLimit(l.bulk_schedule_batch) },
  { label: 'Analytics history', value: (l) => formatLimit(l.analytics_retention_months, 'months') },
];

/** Price fields of a create-checkout / create-subscription answer. */
export interface ServerPrice {
  /** What is charged: the shown price, GST included. */
  amount: number;
  /** Taxable value inside the amount. */
  baseAmount: number;
  /** GST inside the amount. */
  gstAmount: number;
  interval: BillingInterval;
}

/**
 * Checks a checkout answer against the price on screen before the payment window opens.
 * expectedPrice is the price shown (GST included); the server must charge exactly that.
 * Returns the server's amounts, or null when they do not add up or differ from what was shown.
 */
export function checkServerPrice(data: unknown, expectedPrice: number, interval: BillingInterval): ServerPrice | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  const { amount, baseAmount, gstAmount } = d;
  if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(baseAmount) || !Number.isSafeInteger(gstAmount)) return null;
  if (d.interval !== interval || d.currency !== 'INR') return null;
  if (!Number.isSafeInteger(expectedPrice) || amount !== expectedPrice) return null;
  const expected = splitInclusiveGst(expectedPrice);
  if (baseAmount !== expected.base || gstAmount !== expected.gst) return null;
  return { amount: amount as number, baseAmount: baseAmount as number, gstAmount: gstAmount as number, interval };
}

// ── Plan access (trial / lock) ─────────────────────────────────────

export type AccessState = 'paid' | 'trial' | 'member' | 'locked';

export interface PlanAccess {
  state: AccessState;
  plan: string | null;
  trialEndsAt: string | null;
  trialDaysLeft: number;
  canPublish: boolean;
  canUseAi: boolean;
}

const STATES: AccessState[] = ['paid', 'trial', 'member', 'locked'];

/** Reads my_plan_access() (snake_case) or the access field of GET /subscription (camelCase). Unknown is null. */
export function parsePlanAccess(data: unknown): PlanAccess | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  const state = STATES.find((s) => s === d.state);
  if (!state) return null;
  const ends = d.trialEndsAt ?? d.trial_ends_at;
  const days = Number(d.trialDaysLeft ?? d.trial_days_left);
  return {
    state,
    plan: typeof d.plan === 'string' ? d.plan : null,
    trialEndsAt: typeof ends === 'string' ? ends : null,
    trialDaysLeft: state === 'trial' && Number.isInteger(days) && days > 0 ? days : 0,
    canPublish: (d.canPublish ?? d.can_publish) === true,
    canUseAi: (d.canUseAi ?? d.can_use_ai) === true,
  };
}

/** "1 day left" / "5 days left". */
export function trialDaysText(days: number): string {
  return `${days} ${days === 1 ? 'day' : 'days'} left`;
}

export const LOCKED_TITLE = 'Your free trial has ended';
export const LOCKED_TEXT = 'Choose a plan to keep publishing and using AI. Your posts, accounts and data are kept.';
export const PLAN_REQUIRED_TEXT = 'Your free trial has ended, so AI tools are paused. Choose a plan to keep creating.';

/** True for the ai-generate PLAN_REQUIRED answer (402 is also used for too few tokens, so the code decides). */
export function isPlanRequiredError(body: unknown): boolean {
  if (typeof body !== 'object' || body === null) return false;
  const b = body as Record<string, unknown>;
  return b.code === 'PLAN_REQUIRED' || b.error === 'PLAN_REQUIRED';
}

/** True for the text the server sends when a locked workspace tries to publish. */
export function isLockedPublishMessage(message: unknown): boolean {
  return typeof message === 'string' && /free trial of this workspace has ended/i.test(message);
}
