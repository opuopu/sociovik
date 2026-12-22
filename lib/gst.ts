// Plan prices include GST. Nothing is added at checkout.
// Keep in step with splitInclusiveGst in supabase/functions/_shared/payments.ts.
export const GST_PERCENT = 18;
export const GST_NOTE = `incl. ${GST_PERCENT}% GST`;

/** Splits a GST-inclusive amount in paise into the base amount and the GST in it. */
export function splitInclusiveGst(amount: number): { base: number; gst: number } {
  const base = Math.round((amount * 100) / (100 + GST_PERCENT));
  return { base, gst: amount - base };
}

/** Rupees with two decimals, from paise. Example: 84661 -> "₹846.61". */
export function formatPaise(amount: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 }).format(amount / 100);
}

/** Example for 99900: "₹846.61 + ₹152.39 GST". */
export function gstBreakdown(amount: number): string {
  const { base, gst } = splitInclusiveGst(amount);
  return `${formatPaise(base)} + ${formatPaise(gst)} GST`;
}
