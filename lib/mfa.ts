// Two-factor (TOTP) decisions. Kept free of Supabase and React so they can be tested on their own.

export type AalLevel = 'aal1' | 'aal2' | (string & {}) | null;

export interface AalState {
  currentLevel: AalLevel;
  nextLevel: AalLevel;
}

export interface FactorLike {
  id: string;
  factor_type: string;
  status: string;
}

/** The user has a verified factor but this session has not passed it yet. */
export function needsCodeStep(aal: AalState | null | undefined): boolean {
  return !!aal && aal.currentLevel === 'aal1' && aal.nextLevel === 'aal2';
}

export type GuardDecision = 'wait' | 'login' | 'code' | 'allow';

/**
 * What a signed-in area should do.
 * aalFor is the user whose assurance level has been read; until it matches, wait.
 * An unreadable level (aal null) is treated as "needs the code", never as "allowed".
 */
export function guardDecision(input: {
  loading: boolean;
  userId: string | null;
  aalFor: string | null;
  aal: AalState | null;
}): GuardDecision {
  if (input.loading) return 'wait';
  if (!input.userId) return 'login';
  if (input.aalFor !== input.userId) return 'wait';
  if (!input.aal || needsCodeStep(input.aal)) return 'code';
  return 'allow';
}

/** The first verified TOTP factor, or null. */
export function verifiedTotpFactor<T extends FactorLike>(factors: readonly T[] | null | undefined): T | null {
  return factors?.find((f) => f.factor_type === 'totp' && f.status === 'verified') ?? null;
}

/** TOTP factors left half-way through setup. */
export function unverifiedTotpFactors<T extends FactorLike>(factors: readonly T[] | null | undefined): T[] {
  return (factors ?? []).filter((f) => f.factor_type === 'totp' && f.status !== 'verified');
}

/** Six digits, spaces and dashes ignored. Anything else gives null. */
export function cleanTotpCode(raw: string | null | undefined): string | null {
  const code = (raw ?? '').replace(/[\s-]/g, '');
  return /^\d{6}$/.test(code) ? code : null;
}

/** Older SDKs return raw SVG, newer ones a data URL. */
export function qrImageSrc(qr: string): string {
  return qr.startsWith('data:') ? qr : `data:image/svg+xml;utf-8,${qr}`;
}

/** A short message for the user. Never includes codes or secrets. */
export function mfaErrorMessage(err: { code?: string; message?: string; status?: number } | null | undefined): string {
  const code = err?.code ?? '';
  const msg = (err?.message ?? '').toLowerCase();
  if (code === 'mfa_verification_failed' || msg.includes('invalid totp') || msg.includes('invalid code')) {
    return 'That code is not correct. Check your authenticator app and try again.';
  }
  if (code === 'mfa_challenge_expired' || msg.includes('expired')) {
    return 'That code has expired. Enter the newest code from your app.';
  }
  if (code === 'over_request_rate_limit' || err?.status === 429) {
    return 'Too many attempts. Wait a minute and try again.';
  }
  if (code === 'mfa_totp_enroll_not_enabled' || code === 'mfa_totp_verify_not_enabled' || msg.includes('not enabled')) {
    return 'Two-factor sign in is not available right now. Please contact support.';
  }
  if (code === 'insufficient_aal') {
    return 'Please confirm with a code from your authenticator app first.';
  }
  return 'Something went wrong with two-factor authentication. Please try again.';
}
