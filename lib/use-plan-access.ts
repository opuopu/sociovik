'use client';

import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { useAuth } from './auth-context';
import { parsePlanAccess, type PlanAccess } from './pricing';

/**
 * Trial and lock state of the signed-in user, from my_plan_access() (ADR-014).
 * Null while loading or when it cannot be read; the server still enforces the rules.
 */
export function usePlanAccess(): PlanAccess | null {
  const { user, profile } = useAuth();
  const [access, setAccess] = useState<PlanAccess | null>(null);
  const userId = user?.id;
  const plan = profile?.plan;

  useEffect(() => {
    if (!userId) {
      setAccess(null);
      return;
    }
    let live = true;
    supabase.rpc('my_plan_access').then(({ data, error }) => {
      if (live) setAccess(error ? null : parsePlanAccess(data));
    });
    return () => { live = false; };
  }, [userId, plan]);

  return access;
}
