// Holidays and festivals shown on the content calendar.
// This list is editable: add, fix or remove rows. Keys are local dates, YYYY-MM-DD.
// Only dates that are fixed by the calendar or confirmed for 2027 are listed. Moon-based
// festivals whose day is announced late (for example Eid, Dussehra, Raksha Bandhan,
// Janmashtami, Ganesh Chaturthi) are left out until their dates are confirmed.

export type HolidayKind = 'national' | 'festival';
export interface Holiday { date: string; name: string; kind: HolidayKind }

export const HOLIDAYS: Holiday[] = [
  { date: '2027-01-01', name: "New Year's Day", kind: 'festival' },
  { date: '2027-01-13', name: 'Lohri', kind: 'festival' },
  { date: '2027-01-14', name: 'Makar Sankranti / Pongal', kind: 'festival' },
  { date: '2027-01-26', name: 'Republic Day', kind: 'national' },
  { date: '2027-03-06', name: 'Maha Shivaratri', kind: 'festival' },
  { date: '2027-03-22', name: 'Holi', kind: 'festival' },
  { date: '2027-03-26', name: 'Good Friday', kind: 'festival' },
  { date: '2027-03-28', name: 'Easter', kind: 'festival' },
  { date: '2027-04-14', name: 'Ambedkar Jayanti / Baisakhi', kind: 'national' },
  { date: '2027-08-15', name: 'Independence Day', kind: 'national' },
  { date: '2027-10-02', name: 'Gandhi Jayanti', kind: 'national' },
  { date: '2027-10-29', name: 'Diwali', kind: 'festival' },
  { date: '2027-12-25', name: 'Christmas', kind: 'festival' },
];

const pad = (n: number) => String(n).padStart(2, '0');

/** The key used by the list for a date in the reader's time zone. */
export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Holidays on one day. */
export function holidaysOn(day: Date | string, list: Holiday[] = HOLIDAYS): Holiday[] {
  const key = typeof day === 'string' ? day : dateKey(day);
  return list.filter((h) => h.date === key);
}
