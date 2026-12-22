// One place to show dates and times the way the person chose (date format, 12/24 h, time zone).
// The choices are the ones of the calendar (calendar_settings, ADR-021). No network, no React: tested with Deno.
// @ts-ignore -- the Deno tests need the .ts ending
import { DEFAULT_SETTINGS, formatClock, keyOf, wallIn, zoneOf, type CalendarSettings } from './calendar-tools.ts';

export type Localisation = CalendarSettings;
export const DEFAULT_LOCALISATION: Localisation = DEFAULT_SETTINGS;

export const LANGUAGES: { value: string; label: string; enabled: boolean }[] = [
  { value: 'en', label: 'English', enabled: true },
  { value: 'hi', label: 'Hindi', enabled: false },
  { value: 'bn', label: 'Bengali', enabled: false },
  { value: 'es', label: 'Spanish', enabled: false },
  { value: 'fr', label: 'French', enabled: false },
  { value: 'de', label: 'German', enabled: false },
  { value: 'pt', label: 'Portuguese', enabled: false },
  { value: 'ar', label: 'Arabic', enabled: false },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "5 Jan 2027", "Jan 5, 2027" or "2027 Jan 5", in the person's time zone. */
export function formatDate(iso: string | Date | null | undefined, s: Localisation): string {
  if (!iso) return '';
  const w = wallIn(typeof iso === 'string' ? new Date(iso) : iso, zoneOf(s));
  const mon = MONTHS[w.m - 1];
  return s.dateFormat === 'mdy' ? `${mon} ${w.d}, ${w.y}` : s.dateFormat === 'ymd' ? `${w.y} ${mon} ${w.d}` : `${w.d} ${mon} ${w.y}`;
}

/** "9:00 AM" or "09:00". */
export function formatClockTime(iso: string | Date | null | undefined, s: Localisation): string {
  if (!iso) return '';
  const w = wallIn(typeof iso === 'string' ? new Date(iso) : iso, zoneOf(s));
  return formatClock(w.h, w.mi, s.hour12);
}

/** "5 Jan 2027, 9:00 AM". */
export function formatStamp(iso: string | Date | null | undefined, s: Localisation): string {
  if (!iso) return '';
  return `${formatDate(iso, s)}, ${formatClockTime(iso, s)}`;
}

/** Day of the week as a number (0 Sunday), for the first-day-of-week rule. */
export const weekStartOf = (s: Localisation): 0 | 1 | 6 => s.weekStart;

/** "2027-01-05" in the person's zone: the key the calendar uses. */
export function dayKeyOf(iso: string | Date, s: Localisation): string {
  const w = wallIn(typeof iso === 'string' ? new Date(iso) : iso, zoneOf(s));
  return keyOf(w.y, w.m, w.d);
}
