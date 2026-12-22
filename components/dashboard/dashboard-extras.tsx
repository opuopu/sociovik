'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Check, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useWorkspace } from '@/lib/workspace-context';
import { listAccounts } from '@/components/inbox/api';
import { platformLabel } from '@/components/analytics/analytics-shared';
import { PlatformIcon } from '@/components/marketing/platforms';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { SkeletonList } from '@/components/ux/skeleton';
import { ErrorState } from '@/components/ux/states';
import { CHECKLIST_STEPS, checklistProgress, readChecklist, type ChecklistState } from '@/lib/dashboard-stats';
import type { InboxAccount } from '@/lib/inbox';

// ---- Explore SocioVik ------------------------------------------------------------

export function ChecklistPart({ refreshKey, onDismiss }: { refreshKey: number; onDismiss: () => void }) {
  const { workspace, role, canDo, isOwner } = useWorkspace();
  const [state, setState] = useState<{ key: string; value: ChecklistState | null; error: string | null } | null>(null);
  const call = useRef(0);
  const wsId = workspace?.id;

  const load = async () => {
    const mine = ++call.current;
    if (!wsId) return;
    const { data, error } = await supabase.rpc('dashboard_onboarding', { p_workspace_id: wsId });
    if (mine !== call.current) return;
    setState({ key: wsId, value: error ? null : readChecklist(data), error: error?.message ?? null });
  };
  useEffect(() => { void load(); }, [wsId, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Steps that this member cannot do are left out.
  const steps = CHECKLIST_STEPS.filter((s) =>
    s.needs === 'connect' ? canDo('connect_accounts')
      : s.needs === 'inbox' ? canDo('view_inbox')
      : s.needs === 'team' ? (isOwner || role === 'admin' || role === 'master_admin')
      : s.key === 'post' || s.key === 'scheduled' ? canDo('create_content') : true);
  const current = state?.key === wsId ? state : null;
  const value = current?.value ?? null;
  const progress = value ? checklistProgress(value, steps) : null;
  if (steps.length === 0) return null;

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-foreground">Explore SocioVik</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {progress ? (progress.done === progress.total ? 'You finished every step.' : `${progress.done} of ${progress.total} steps done`) : 'Steps to get the most out of SocioVik'}
          </p>
        </div>
        <Button variant="ghost" size="icon" className="-mr-2 -mt-1 shrink-0" onClick={onDismiss} aria-label="Hide Explore SocioVik">
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
      <Progress value={progress?.percent ?? 0} className="mt-4" aria-label="Steps done" role="progressbar" aria-valuenow={progress?.percent ?? 0} aria-valuemin={0} aria-valuemax={100} />
      {current?.error ? (
        <ErrorState title="Could not load the steps" message={current.error} onRetry={load} />
      ) : (
        <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {steps.map((step) => {
            const done = !!value?.[step.key];
            return (
              <li key={step.key}>
                <Link
                  href={step.href}
                  className="group flex h-full items-start gap-3 rounded-xl border border-border/70 p-4 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${done ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/60'}`}
                    aria-hidden="true"
                  >
                    {done && <Check className="h-3 w-3" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm font-semibold ${done ? 'text-muted-foreground line-through' : 'text-foreground'}`}>{step.label}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{step.hint}</span>
                    <span className="sr-only">{done ? 'Done' : 'Not done'}</span>
                  </span>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

// ---- Inbox ---------------------------------------------------------------------

export function InboxPart({ refreshKey }: { refreshKey: number }) {
  const { workspace } = useWorkspace();
  const wsId = workspace?.id;
  const [state, setState] = useState<{ key: string; accounts: InboxAccount[]; error: string | null; missing: boolean } | null>(null);
  const call = useRef(0);

  const load = async () => {
    const mine = ++call.current;
    if (!wsId) return;
    const res = await listAccounts(wsId);
    if (mine !== call.current) return;
    setState({ key: wsId, accounts: res.data ?? [], error: res.error, missing: res.missing });
  };
  useEffect(() => { void load(); }, [wsId, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = state?.key === wsId ? state : null;
  const enabled = (current?.accounts ?? []).filter((a) => a.is_enabled);
  const unread = enabled.reduce((sum, a) => sum + Number(a.unread_count), 0);

  return (
    <Card className="min-w-0">
      <div className="flex items-center justify-between gap-3 px-5 pt-4">
        <div>
          <h3 className="text-base font-semibold text-foreground">Inbox</h3>
          {current && !current.error && enabled.length > 0 && (
            <p className="text-sm text-muted-foreground">{unread.toLocaleString('en-IN')} unread {unread === 1 ? 'conversation' : 'conversations'}</p>
          )}
        </div>
        <Button variant="ghost" className="-mr-3 shrink-0 px-3 text-primary" asChild>
          <Link href="/dashboard/inbox">Open inbox <ArrowUpRight className="ml-1 h-4 w-4" aria-hidden="true" /></Link>
        </Button>
      </div>
      {!current ? <SkeletonList count={3} /> : current.error ? (
        current.missing
          ? <p className="px-5 pb-5 pt-2 text-sm text-muted-foreground">The inbox is not ready yet.</p>
          : <ErrorState title="Could not load the inbox" message={current.error} onRetry={load} />
      ) : enabled.length === 0 ? (
        <p className="px-5 pb-5 pt-2 text-sm text-muted-foreground">No account has the inbox turned on. Open the inbox to turn it on for an account.</p>
      ) : (
        <ul className="divide-y divide-border/70 pt-2">
          {enabled.slice(0, 8).map((a) => (
            <li key={a.account_id}>
              <Link href="/dashboard/inbox" className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <PlatformIcon platform={a.platform} className="h-5 w-5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-foreground">{a.name || a.username || platformLabel(a.platform)}</span>
                  <span className="block text-xs text-muted-foreground">{platformLabel(a.platform)}</span>
                </span>
                <span className={`shrink-0 text-sm tabular-nums ${Number(a.unread_count) > 0 ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>
                  {Number(a.unread_count) > 0 ? `${Number(a.unread_count).toLocaleString('en-IN')} unread` : 'All read'}
                </span>
              </Link>
            </li>
          ))}
          {enabled.length > 8 && <li className="px-5 py-3 text-sm text-muted-foreground">Showing 8 of {enabled.length} accounts</li>}
        </ul>
      )}
    </Card>
  );
}
