// Plan prices already include 18% GST; nothing is added at checkout (ADR-036).
// Keep in step with splitInclusiveGst in supabase/functions/_shared/payments.ts.
export const GST_PERCENT = 18;
export const GST_NOTE = `incl. ${GST_PERCENT}% GST`;

/**
 * Splits a GST-inclusive amount in paise (a price, charge or invoice total) into the taxable value and
 * the GST in it. The taxable value is rounded half up to the paisa, in whole numbers only; the GST is
 * the rest. Example: 159900 -> base 135508, gst 24392.
 */
export function splitInclusiveGst(amount: number): { base: number; gst: number } {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Amount must be a whole number of paise');
  const divisor = 100 + GST_PERCENT;
  const base = Math.floor((amount * 200 + divisor) / (divisor * 2));
  return { base, gst: amount - base };
}

/** Rupees with two decimals, from paise. Example: 84661 -> "₹846.61". */
export function formatPaise(amount: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 }).format(amount / 100);
}

/** Example for a charge of 159900: "₹1,355.08 + ₹243.92 GST". */
export function gstBreakdown(amount: number): string {
  const { base, gst } = splitInclusiveGst(amount);
  return `${formatPaise(base)} + ${formatPaise(gst)} GST`;
}
