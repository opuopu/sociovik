/**
 * Cookie consent: what the visitor allowed, kept in the first-party cookie `sv_consent`.
 * No imports from the app, so it can be tested on its own.
 */

export const CONSENT_COOKIE = 'sv_consent';
/** Raise this to ask everyone again. */
export const CONSENT_VERSION = 1;
/** Sent on window after a choice is saved. */
export const CONSENT_CHANGE_EVENT = 'sv-consent-change';
/** Sent on window to reopen the settings panel. */
export const CONSENT_OPEN_EVENT = 'sv-consent-open';

const MAX_AGE = 365 * 24 * 60 * 60;

/** The cookies a visitor can turn off. Necessary ones are always on. */
export interface ConsentChoice { analytics: boolean; marketing: boolean }
export interface Consent extends ConsentChoice { v: number; ts: number }

export const ACCEPT_ALL: ConsentChoice = { analytics: true, marketing: true };
export const REJECT_ALL: ConsentChoice = { analytics: false, marketing: false };

/** Null when there is no usable choice for this version. Then nothing optional may load. */
export function parseConsent(cookies: string): Consent | null {
  const entry = cookies.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${CONSENT_COOKIE}=`));
  if (!entry) return null;
  try {
    const data = JSON.parse(decodeURIComponent(entry.slice(CONSENT_COOKIE.length + 1)));
    if (data?.v !== CONSENT_VERSION) return null;
    // Only a real `true` counts as consent.
    return { v: CONSENT_VERSION, analytics: data.analytics === true, marketing: data.marketing === true, ts: Number(data.ts) || 0 };
  } catch {
    return null;
  }
}

/** The string to assign to document.cookie. */
export function serializeConsent(choice: ConsentChoice, secure: boolean, now = Date.now()): string {
  const value: Consent = { v: CONSENT_VERSION, analytics: choice.analytics, marketing: choice.marketing, ts: now };
  return `${CONSENT_COOKIE}=${encodeURIComponent(JSON.stringify(value))}; Path=/; Max-Age=${MAX_AGE}; SameSite=Lax${secure ? '; Secure' : ''}`;
}

export function readConsent(): Consent | null {
  return parseConsent(document.cookie);
}

export function saveConsent(choice: ConsentChoice): void {
  document.cookie = serializeConsent(choice, location.protocol === 'https:');
  // The choice travels with the event, so it applies even when cookies are blocked.
  window.dispatchEvent(new CustomEvent<ConsentChoice>(CONSENT_CHANGE_EVENT, { detail: choice }));
}
