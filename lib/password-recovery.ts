/** Returns the access token from a password recovery link, or null for any other URL hash. */
export function recoveryTokenFromHash(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  return params.get('type') === 'recovery' ? params.get('access_token') || null : null;
}

/** True only when the current session was opened by the recovery link of this page load. */
export function isRecoverySession(linkToken: string | null, sessionToken: string | null | undefined): boolean {
  return !!linkToken && linkToken === sessionToken;
}

/**
 * True when a reset request never reached the server. Every other error must stay
 * hidden: the server sends some of them (wait times, mail failures) only for emails that exist.
 */
export function resetRequestNotSent(error: { status?: number } | null): boolean {
  return !!error && !error.status;
}
