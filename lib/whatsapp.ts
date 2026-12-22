/** A wa.me link from a phone number with country code, or null when the number is empty or not a number. */
export function whatsappLink(raw: string | undefined | null): string | null {
  const digits = (raw ?? '').replace(/[\s()+-]/g, '');
  return /^\d{8,15}$/.test(digits) ? `https://wa.me/${digits}` : null;
}
