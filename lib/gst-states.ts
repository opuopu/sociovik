// Indian states and union territories with their GST state codes (first two digits of a GSTIN).
// Names are the exact text saved as users_profile.billing_state and compared with the seller
// state (INVOICE_STATE) on the tax invoice. Keep in step with
// supabase/migrations/20261226120000_buyer_tax_details.sql.

export interface GstState {
  code: string;
  name: string;
}

export const GST_STATES: readonly GstState[] = [
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
];

/** Same pattern as the database CHECK on users_profile.billing_gstin. */
export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const BY_NAME = new Map(GST_STATES.map((s) => [s.name, s]));
const BY_CODE = new Map(GST_STATES.map((s) => [s.code, s]));
// GSTINs issued before the 2020 merger of Dadra and Nagar Haveli (26) with Daman and Diu (25)
// can still start with 25.
const OLD_CODES = new Map([['25', 'Dadra and Nagar Haveli and Daman and Diu']]);

export function isGstState(name: unknown): name is string {
  return typeof name === 'string' && BY_NAME.has(name);
}

export function gstStateCode(name: unknown): string | null {
  return typeof name === 'string' ? BY_NAME.get(name)?.code ?? null : null;
}

/** Uppercased, with spaces removed: what the user meant to type. */
export function normaliseGstin(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, '').toUpperCase();
}

/** State name for a GSTIN's first two digits, or null when the code is not a state/UT. */
export function stateFromGstin(gstin: unknown): string | null {
  const code = normaliseGstin(gstin).slice(0, 2);
  return BY_CODE.get(code)?.name ?? OLD_CODES.get(code) ?? null;
}

export type BuyerTaxResult =
  | { ok: true; state: string | null; gstin: string | null }
  | { ok: false; error: string };

/**
 * Checks the buyer's billing details with the same rules as the database.
 * State is optional; GSTIN is optional, but when given it must be valid and its
 * code sets (or must match) the state.
 */
export function validateBuyerTax(state: unknown, gstin: unknown): BuyerTaxResult {
  const g = normaliseGstin(gstin);
  const s = typeof state === 'string' && state.trim() !== '' ? state.trim() : null;
  if (s !== null && !isGstState(s)) return { ok: false, error: 'Choose a state from the list.' };
  if (g === '') return { ok: true, state: s, gstin: null };
  if (!GSTIN_RE.test(g)) return { ok: false, error: 'Enter a valid 15-character GSTIN.' };
  const fromCode = stateFromGstin(g);
  if (!fromCode) return { ok: false, error: 'The GSTIN does not start with a valid state code.' };
  if (s !== null && s !== fromCode) return { ok: false, error: `This GSTIN is registered in ${fromCode}, not ${s}.` };
  return { ok: true, state: fromCode, gstin: g };
}
