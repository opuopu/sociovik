'use client';

import { useEffect, useState } from 'react';
import { listAllWorkspaceAccounts } from '@/lib/team-access';
import { listAccountGroups, type AccountGroup } from '@/lib/account-groups';
import { addFeed, feedInputProblem, MODE_LABELS, updateFeed, type FeedInput, type FeedMode, type RssFeed } from '@/lib/rss';
import type { PickerAccount } from '@/lib/compose-plan';
import { AccountPicker } from '@/components/publish/account-picker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const NONE = 'none';
const MODES: FeedMode[] = ['review', 'auto_queue'];
const MODE_HELP: Record<FeedMode, string> = {
  review: 'New items wait in Feed Content. You choose which ones to post.',
  auto_queue: 'Each new item is added to the queue of every chosen account, at its next free time.',
};

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  feed: RssFeed | null; // null adds a feed
  onSaved: () => void;
}

export function FeedDialog({ open, onOpenChange, workspaceId, feed, onSaved }: Props) {
  const [form, setForm] = useState<FeedInput>({ url: '', name: '', mode: 'review', accountIds: [], groupId: null });
  const [accounts, setAccounts] = useState<PickerAccount[]>([]);
  const [groups, setGroups] = useState<AccountGroup[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setProblem(null);
    setForm(feed
      ? { url: feed.url, name: feed.name, mode: feed.mode, accountIds: feed.account_ids, groupId: feed.group_id }
      : { url: '', name: '', mode: 'review', accountIds: [], groupId: null });
    let alive = true;
    (async () => {
      const [acc, grp] = await Promise.all([listAllWorkspaceAccounts(workspaceId), listAccountGroups(workspaceId)]);
      if (!alive) return;
      setLoadError(acc.error || grp.error || null);
      setAccounts(acc.accounts.filter((a) => a.can_post).map((a) => ({
        id: a.id, platform: a.platform, name: a.name || a.username || a.platform, handle: a.username, connection_status: a.connection_status,
      })));
      setGroups(grp.groups);
    })();
    return () => { alive = false; };
  }, [open, feed, workspaceId]);

  const save = async () => {
    if (saving) return;
    setProblem(null);
    const p = feedInputProblem(form);
    if (p) { setProblem(p); return; }
    setSaving(true);
    setProblem(null);
    const error = feed ? await updateFeed(feed.id, form) : (await addFeed(workspaceId, form)).error;
    setSaving(false);
    if (error) { setProblem(error); return; }
    onOpenChange(false);
    onSaved();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{feed ? 'Edit feed' : 'Add feed'}</DialogTitle>
          <DialogDescription>
            {feed ? 'Change how new items from this feed are used.' : 'Paste the address of an RSS or Atom feed. We check it before saving.'}
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <div className="space-y-1.5">
            <Label htmlFor="feed-url">Feed address</Label>
            <Input id="feed-url" type="url" inputMode="url" placeholder="https://example.com/feed" value={form.url}
              onChange={(e) => { setProblem(null); setForm({ ...form, url: e.target.value }); }} disabled={!!feed} required autoFocus={!feed} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="feed-name">Name <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Input id="feed-name" maxLength={120} placeholder="The feed's own title is used when empty" value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>

          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-sm font-medium text-foreground">New items</legend>
            {MODES.map((m) => (
              <label key={m} className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${form.mode === m ? 'border-primary bg-accent' : 'border-border'}`}>
                <input type="radio" name="feed-mode" value={m} checked={form.mode === m} onChange={() => setForm({ ...form, mode: m })}
                  className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]" />
                <span>
                  <span className="block text-sm font-semibold text-foreground">{MODE_LABELS[m]}</span>
                  <span className="block text-xs text-muted-foreground">{MODE_HELP[m]}</span>
                </span>
              </label>
            ))}
          </fieldset>

          {form.mode === 'auto_queue' && (
            <p className="rounded-lg bg-accent p-3 text-xs text-accent-foreground">
              Posting times come from each account&apos;s queue (Setup, Queue templates). Accounts without times are skipped.
            </p>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="feed-group">Account group <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Select value={form.groupId ?? NONE} onValueChange={(v) => setForm({ ...form, groupId: v === NONE ? null : v })}>
              <SelectTrigger id="feed-group"><SelectValue placeholder="No group" /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No group</SelectItem>
                {groups.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <p className="text-sm font-medium text-foreground">
              Accounts <span className="font-normal text-muted-foreground">{form.mode === 'review' ? '(optional)' : ''}</span>
            </p>
            {accounts.length === 0
              ? <p className="text-sm text-muted-foreground">No accounts you can post to.</p>
              : <AccountPicker accounts={accounts} selected={form.accountIds} onChange={(ids) => setForm({ ...form, accountIds: ids })} idPrefix="feed" />}
          </div>

          {loadError && <p className="text-sm text-destructive" role="alert">Some lists could not be loaded: {loadError}</p>}
          {problem && <p className="text-sm text-destructive" role="alert">{problem}</p>}

          <div className="sticky -bottom-5 z-10 -mx-5 flex flex-col-reverse gap-2 border-t border-border bg-background px-5 py-3 sm:-bottom-6 sm:-mx-6 sm:px-6 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" pending={saving}>{feed ? 'Save' : 'Check and add'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
