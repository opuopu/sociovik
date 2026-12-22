// Plan prices are shown before GST; 18% GST is added at checkout (ADR-014).
// Keep in step with addGst and splitInclusiveGst in supabase/functions/_shared/payments.ts.
export const GST_PERCENT = 18;
export const GST_NOTE = `+ ${GST_PERCENT}% GST`;

/** Adds GST to a price in paise, rounded half up to the paisa. Example: 159900 -> total 188682. */
export function addGst(base: number): { base: number; gst: number; total: number } {
  if (!Number.isSafeInteger(base) || base < 0) throw new Error('Amount must be a whole number of paise');
  const gst = Math.floor((base * GST_PERCENT + 50) / 100);
  return { base, gst, total: base + gst };
}

/** Splits a GST-inclusive amount in paise (a charge or invoice total) into the base amount and the GST in it. */
export function splitInclusiveGst(amount: number): { base: number; gst: number } {
  const base = Math.round((amount * 100) / (100 + GST_PERCENT));
  return { base, gst: amount - base };
}

/** Rupees with two decimals, from paise. Example: 84661 -> "₹846.61". */
export function formatPaise(amount: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 }).format(amount / 100);
}

/** Example for a charge of 188682: "₹1,599.00 + ₹287.82 GST". */
export function gstBreakdown(amount: number): string {
  const { base, gst } = splitInclusiveGst(amount);
  return `${formatPaise(base)} + ${formatPaise(gst)} GST`;
}
