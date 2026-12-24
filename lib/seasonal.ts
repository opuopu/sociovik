export type SeasonalTheme = 'winter' | null;

/** The decoration to show on the public site: winter from 1 December to 10 January, by the visitor's own clock. */
export function seasonalTheme(date = new Date()): SeasonalTheme {
  const month = date.getMonth();
  return month === 11 || (month === 0 && date.getDate() <= 10) ? 'winter' : null;
}
