'use client';

import { useEffect, useState } from 'react';
import { loadSettings } from '@/lib/calendar-data';
import { DEFAULT_LOCALISATION, type Localisation } from '@/lib/localisation';

// One read for the whole page. Saving in Settings tells the others.
let cached: Localisation | null = null;
let pending: Promise<Localisation> | null = null;
const listeners = new Set<(s: Localisation) => void>();

export function setLocalisation(next: Localisation) {
  cached = next;
  listeners.forEach((fn) => fn(next));
}

/** The person's date and time choices. The default shows until the saved ones arrive. */
export function useLocalisation(): Localisation {
  const [value, setValue] = useState<Localisation>(cached ?? DEFAULT_LOCALISATION);
  useEffect(() => {
    listeners.add(setValue);
    if (!cached) {
      pending ??= loadSettings().then((s) => { cached = s ?? DEFAULT_LOCALISATION; return cached; }).finally(() => { pending = null; });
      pending.then((s) => setValue(s));
    }
    return () => { listeners.delete(setValue); };
  }, []);
  return value;
}
