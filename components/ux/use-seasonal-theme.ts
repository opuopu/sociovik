import { useEffect, useState } from 'react';
import { seasonalTheme, type SeasonalTheme } from '@/lib/seasonal';

/** Read after mounting: pages are built ahead of time, so the build date must not decide the season. */
export function useSeasonalTheme(): SeasonalTheme {
  const [theme, setTheme] = useState<SeasonalTheme>(null);
  useEffect(() => setTheme(seasonalTheme()), []);
  return theme;
}
