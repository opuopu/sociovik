'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { workspaceMfaGate } from '@/lib/workspace-security';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { PageContainer } from '@/components/ux/page-container';

/**
 * Shown instead of the page when the workspace asks for two-factor sign in and this
 * person has not set it up (ADR-029). The database refuses the data anyway.
 */
export function MfaRequiredGate() {
  const { refreshAal } = useAuth();
  const { workspace, workspaces, switchWorkspace } = useWorkspace();
  const [checking, setChecking] = useState(false);
  const [stillMissing, setStillMissing] = useState(false);
  const others = workspaces.filter((w) => w.id !== workspace?.id && workspaceMfaGate(w, null) === 'allow');

  const checkAgain = async () => {
    setChecking(true);
    setStillMissing(false);
    const aal = await refreshAal();
    setChecking(false);
    if (aal?.currentLevel !== 'aal2') setStillMissing(true);
  };

  return (
    <PageContainer>
      <Card className="mx-auto mt-6 max-w-lg">
        <CardContent className="space-y-5 pt-6">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0 space-y-1">
              <h1 className="text-lg font-semibold text-foreground">Two-factor sign in is required</h1>
              <p className="text-sm text-muted-foreground">
                {workspace?.name ? <><span className="font-medium text-foreground">{workspace.name}</span> asks</> : 'This workspace asks'} every
                member to sign in with a code from an authenticator app. Set it up once, then come back here.
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button asChild className="w-full sm:w-auto">
              <Link href="/settings#two-factor">Set up two-factor</Link>
            </Button>
            <Button variant="outline" className="w-full sm:w-auto" pending={checking} disabled={checking} onClick={checkAgain}>
              I have set it up
            </Button>
          </div>
          {stillMissing && (
            <p role="alert" className="text-sm text-destructive">
              Two-factor is not on for this sign in yet. Finish the setup in Settings, or sign out and in again.
            </p>
          )}
          {others.length > 0 && (
            <div className="space-y-2 border-t border-border/70 pt-4">
              <p className="text-sm text-muted-foreground">Or open another workspace:</p>
              <ul className="flex flex-wrap gap-2">
                {others.slice(0, 6).map((w) => (
                  <li key={w.id}>
                    <Button variant="outline" size="sm" onClick={() => switchWorkspace(w.id)}>{w.name}</Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>
    </PageContainer>
  );
}
