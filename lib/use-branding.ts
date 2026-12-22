'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { BRANDING_EVENT, type Branding } from '@/lib/branding';

/** Loads the white label row of a workspace and follows changes saved from the settings page. */
export function useBranding(workspaceId: string | undefined) {
  const [branding, setBranding] = useState<Branding | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!workspaceId) { setBranding(null); return; }
    setLoading(true);
    const { data, error: err } = await supabase
      .from('workspace_branding').select('*').eq('workspace_id', workspaceId).maybeSingle();
    // Until the migration is applied the table is missing: the default theme stays.
    setError(err && !/workspace_branding|42P01|PGRST205/.test(err.message + (err.code ?? '')) ? err.message : null);
    setBranding(err ? null : (data as Branding | null));
    setLoading(false);
  }, [workspaceId]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<Branding | null>).detail;
      if (!detail || detail.workspace_id === workspaceId) setBranding(detail ?? null);
    };
    window.addEventListener(BRANDING_EVENT, onChange);
    return () => window.removeEventListener(BRANDING_EVENT, onChange);
  }, [workspaceId]);

  return { branding, loading, error, reload: load };
}
