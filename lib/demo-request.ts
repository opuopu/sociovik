// Dates and times of the "Request a demo" page. Pure, so it can be tested.

export const DAYS_AHEAD = 60;
const FIRST_HOUR = 9;
const LAST_HOUR = 18;
export const DEMO_MINUTES = 30;

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** The first and last day that can be chosen: from tomorrow on. */
export function demoRange(now: Date): { from: Date; to: Date } {
  const from = midnight(now);
  from.setDate(from.getDate() + 1);
  const to = midnight(now);
  to.setDate(to.getDate() + DAYS_AHEAD);
  return { from, to };
}

export function isDemoDay(day: Date, now: Date): boolean {
  const { from, to } = demoRange(now);
  const d = midnight(day);
  return d >= from && d <= to && d.getDay() !== 0 && d.getDay() !== 6;
}

export function firstDemoDay(now: Date): Date {
  const day = demoRange(now).from;
  while (!isDemoDay(day, now)) day.setDate(day.getDate() + 1);
  return day;
}

/** Start times of a day in the visitor's own time zone. Empty for a day that cannot be chosen. */
export function demoSlots(day: Date, now: Date): Date[] {
  if (!isDemoDay(day, now)) return [];
  const slots: Date[] = [];
  for (let minutes = FIRST_HOUR * 60; minutes + DEMO_MINUTES <= LAST_HOUR * 60; minutes += DEMO_MINUTES) {
    slots.push(new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minutes / 60), minutes % 60));
  }
  return slots;
}

export interface DemoForm {
  name: string;
  email: string;
  phone: string;
  company: string;
  note: string;
}
export type DemoErrors = Partial<Record<keyof DemoForm, string>>;

/** The server checks the same again. */
export function demoErrors(form: DemoForm): DemoErrors {
  const errors: DemoErrors = {};
  if (form.name.trim().length < 2) errors.name = 'Enter your name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) errors.email = 'Enter a valid email address.';
  const digits = form.phone.replace(/\D/g, '').length;
  if (!/^[+\d\s().-]+$/.test(form.phone.trim()) || digits < 7 || digits > 15) errors.phone = 'Enter your phone number with the country code.';
  return errors;
}
