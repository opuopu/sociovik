'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/hooks/use-toast';
import { canChangeMfaSetting, mfaSettingError, workspaceRequiresMfa } from '@/lib/workspace-security';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';

/** Workspace setting: every member must use two-factor sign in (ADR-029). */
export function WorkspaceSecurityCard() {
  const { aal } = useAuth();
  const { workspace, role, isOwner, refreshWorkspace } = useWorkspace();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!workspace) return null;

  const on = workspaceRequiresMfa(workspace);
  const rights = canChangeMfaSetting(role, isOwner, aal);

  const change = async (next: boolean) => {
    setBusy(true);
    setError(null);
    const { error: rpcError } = await supabase.rpc('set_workspace_require_mfa', { p_workspace_id: workspace.id, p_on: next });
    if (rpcError) {
      setError(mfaSettingError(rpcError.message));
    } else {
      await refreshWorkspace();
      toast({ title: next ? 'Two-factor is now required' : 'Two-factor is no longer required', variant: 'success' });
    }
    setBusy(false);
  };

  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-muted-foreground" aria-hidden="true" />Security
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <label htmlFor="require-mfa" className="text-sm font-medium text-foreground">Require two-factor sign in</label>
            <p id="require-mfa-help" className="text-sm text-muted-foreground">
              Members without two-factor are asked to set it up and cannot use this workspace until they do.
            </p>
          </div>
          <Switch
            id="require-mfa"
            checked={on}
            disabled={busy || !rights.allowed}
            onCheckedChange={change}
            aria-describedby="require-mfa-help"
          />
        </div>
        {!rights.allowed && rights.reason && (
          <p className="text-sm text-muted-foreground">
            {rights.reason}{' '}
            {aal?.currentLevel !== 'aal2' && (isOwner || role === 'admin') && (
              <Link href="/settings#two-factor" className="font-medium text-primary underline-offset-4 hover:underline">Set it up in Settings</Link>
            )}
          </p>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}
