'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useWorkspace } from '@/lib/workspace-context';
import { listAllWorkspaceAccounts } from '@/lib/team-access';
import { requeueAccountPosts } from '@/lib/queue-templates';
import { PLATFORM_PUBLISH_CONFIG } from '@/lib/publish';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Repeat2 } from 'lucide-react';

interface Acct { id: string; label: string }

/**
 * "Requeue": moves the queued posts of one account to the earliest free times of its queue template
 * (ADR-018). Posts keep their order. Nothing moves until this button is pressed.
 */
export function RequeueCard() {
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const [accounts, setAccounts] = useState<Acct[]>([]);
  const [accountId, setAccountId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!workspace) return;
    let stale = false;
    listAllWorkspaceAccounts(workspace.id).then((r) => {
      if (stale) return;
      if (r.error) { setError(r.error); return; }
      setAccounts(r.accounts.filter((a) => a.can_post && a.is_active !== false && a.platform !== 'whatsapp')
        .map((a) => ({ id: a.id, label: `${PLATFORM_PUBLISH_CONFIG[a.platform]?.label ?? a.platform}: ${a.name || a.username || 'Account'}` })));
    });
    return () => { stale = true; };
  }, [workspace]);

  const run = async () => {
    if (!workspace || !accountId) return;
    setBusy(true);
    const r = await requeueAccountPosts(accountId, workspace.id);
    setBusy(false);
    if (r.error) toast({ title: 'Could not requeue', description: r.error, variant: 'destructive' });
    else toast({ title: r.moved === 0 ? 'Nothing to move' : `${r.moved} post${r.moved === 1 ? '' : 's'} moved`, variant: 'success' });
  };

  return (
    <section aria-labelledby="requeue-title" className="mb-6 rounded-xl border border-border bg-card p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h2 id="requeue-title" className="flex items-center gap-2 text-base font-semibold text-foreground">
            <Repeat2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />Requeue an account
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Fills the gaps left by deleted posts. Posts added to the queue move to the earliest free times, in the same order.
            Times come from the <Link href="/dashboard/setup/queue-templates" className="font-medium text-primary underline">queue templates</Link>.
          </p>
          {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Select value={accountId} onValueChange={setAccountId}>
            <SelectTrigger className="h-11 w-full sm:w-72" aria-label="Account to requeue"><SelectValue placeholder="Choose an account" /></SelectTrigger>
            <SelectContent>{accounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.label}</SelectItem>)}</SelectContent>
          </Select>
          <Button onClick={run} pending={busy} disabled={!accountId}>Requeue</Button>
        </div>
      </div>
    </section>
  );
}
