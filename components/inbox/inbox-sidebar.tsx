'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { type InboxAccount, type InboxKind, type InboxTag, type InboxView, ALL_KINDS } from '@/lib/inbox';
import { platformLabel } from './conversation-list';
import { cn } from '@/lib/utils';
import { Inbox, Pencil, Plus, Tag } from 'lucide-react';

const KIND_ROWS: { id: InboxKind; label: string }[] = [
  { id: 'comment', label: 'Comments' }, { id: 'mention', label: 'Mentions' }, { id: 'message', label: 'Messages' },
];

interface Props {
  views: InboxView[];
  viewId: string;
  totalUnread: number;
  accounts: InboxAccount[];
  canManage: boolean;
  kinds: InboxKind[];
  tags: InboxTag[];
  activeTag: string;
  onView: (id: string) => void;
  onKinds: (kind: InboxKind) => void;
  onTag: (tag: string) => void;
  /** Resolves with an error text, or null when saved. */
  onSave: (id: string | null, name: string, accountIds: string[]) => Promise<string | null>;
  onDelete: (id: string) => Promise<string | null>;
}

const ROW = 'flex min-h-10 w-full items-center justify-between gap-2 rounded-lg px-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function InboxSidebar(p: Props) {
  const [editing, setEditing] = useState<InboxView | 'new' | null>(null);
  const checked = (k: InboxKind) => (p.kinds.length ? p.kinds.includes(k) : ALL_KINDS.includes(k));

  return (
    <nav aria-label="Inboxes and filters" className="space-y-5 p-3">
      <section aria-label="Inboxes" className="space-y-1">
        <div className="flex items-center justify-between px-3">
          <h2 className="text-xs font-semibold text-muted-foreground">Inboxes</h2>
          {p.canManage && (
            <button type="button" onClick={() => setEditing('new')} aria-label="Create an inbox"
              className="flex h-10 w-10 items-center justify-center rounded-lg lg:h-8 lg:w-8 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
        <ul className="space-y-0.5">
          <li>
            <button type="button" onClick={() => p.onView('')} aria-current={p.viewId === '' ? 'true' : undefined}
              className={cn(ROW, p.viewId === '' ? 'bg-accent font-semibold text-accent-foreground' : 'text-foreground hover:bg-muted')}>
              <span className="flex min-w-0 items-center gap-2"><Inbox className="h-4 w-4 flex-shrink-0" aria-hidden="true" /><span className="truncate">All accounts</span></span>
              <Count n={p.totalUnread} />
            </button>
          </li>
          {p.views.map((v) => (
            <li key={v.id} className="group flex items-center gap-0.5">
              <button type="button" onClick={() => p.onView(v.id)} aria-current={p.viewId === v.id ? 'true' : undefined}
                className={cn(ROW, 'min-w-0 flex-1', p.viewId === v.id ? 'bg-accent font-semibold text-accent-foreground' : 'text-foreground hover:bg-muted')}>
                <span className="truncate">{v.name}</span>
                <Count n={v.unread_count} />
              </button>
              {p.canManage && (
                <button type="button" onClick={() => setEditing(v)} aria-label={`Edit ${v.name}`}
                  className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg lg:h-8 lg:w-8 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
        {p.views.length === 0 && (
          <p className="px-3 pt-1 text-xs text-muted-foreground">
            {p.canManage ? 'Create an inbox to group some of your accounts.' : 'No inboxes yet.'}
          </p>
        )}
      </section>

      <section aria-label="Types" className="space-y-1">
        <h2 className="px-3 text-xs font-semibold text-muted-foreground">Show</h2>
        {KIND_ROWS.map((k) => (
          <label key={k.id} className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-sm text-foreground hover:bg-muted">
            <Checkbox checked={checked(k.id)} onCheckedChange={() => p.onKinds(k.id)} aria-label={k.label} />
            {k.label}
          </label>
        ))}
      </section>

      <section aria-label="Tags" className="space-y-1">
        <h2 className="px-3 text-xs font-semibold text-muted-foreground">Tags</h2>
        {p.tags.length === 0 ? (
          <p className="px-3 text-xs text-muted-foreground">Tags you add to a conversation show up here.</p>
        ) : (
          <ul className="space-y-0.5">
            {p.tags.map((t) => {
              const on = p.activeTag.toLowerCase() === t.tag.toLowerCase();
              return (
                <li key={t.tag}>
                  <button type="button" aria-pressed={on} onClick={() => p.onTag(on ? '' : t.tag)}
                    className={cn(ROW, on ? 'bg-accent font-semibold text-accent-foreground' : 'text-foreground hover:bg-muted')}>
                    <span className="flex min-w-0 items-center gap-2"><Tag className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" aria-hidden="true" /><span className="truncate">{t.tag}</span></span>
                    <span className="text-xs tabular-nums text-muted-foreground">{t.conversation_count}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {editing && (
        <ViewDialog key={editing === 'new' ? 'new' : editing.id} view={editing === 'new' ? null : editing} accounts={p.accounts}
          onClose={() => setEditing(null)} onSave={p.onSave} onDelete={p.onDelete} />
      )}
    </nav>
  );
}

function Count({ n }: { n: number }) {
  if (n <= 0) return null;
  return <span className="flex-shrink-0 rounded-full bg-primary px-1.5 text-xs font-semibold tabular-nums text-primary-foreground" aria-label={`${n} unread`}>{n > 99 ? '99+' : n}</span>;
}

function ViewDialog({ view, accounts, onClose, onSave, onDelete }: {
  view: InboxView | null; accounts: InboxAccount[]; onClose: () => void;
  onSave: Props['onSave']; onDelete: Props['onDelete'];
}) {
  const [name, setName] = useState(view?.name ?? '');
  const [ids, setIds] = useState<string[]>(view?.account_ids ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => { if (!confirmDelete) return; const t = setTimeout(() => setConfirmDelete(false), 4000); return () => clearTimeout(t); }, [confirmDelete]);

  const toggle = (id: string) => setIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const save = async () => {
    if (!name.trim()) { setError('Give the inbox a name.'); return; }
    setBusy(true); setError(null);
    const err = await onSave(view?.id ?? null, name.trim(), ids);
    setBusy(false);
    if (err) setError(err); else onClose();
  };
  const remove = async () => {
    if (!view) return;
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setBusy(true); setError(null);
    const err = await onDelete(view.id);
    setBusy(false);
    if (err) setError(err); else onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{view ? 'Edit inbox' : 'Create an inbox'}</DialogTitle>
          <DialogDescription>An inbox shows the conversations of the accounts you pick.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="inbox-view-name" className="text-sm font-medium text-foreground">Name</label>
            <Input id="inbox-view-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="For example, Support pages"
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void save(); } }} />
          </div>
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium text-foreground">Accounts</legend>
            {accounts.length === 0 ? (
              <p className="text-sm text-muted-foreground">No accounts with the inbox switched on.</p>
            ) : (
              <ul className="max-h-60 space-y-0.5 overflow-y-auto rounded-lg border border-border p-1">
                {accounts.map((a) => (
                  <li key={a.account_id}>
                    <label className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm text-foreground hover:bg-muted">
                      <Checkbox checked={ids.includes(a.account_id)} onCheckedChange={() => toggle(a.account_id)} />
                      <span className="min-w-0 flex-1 truncate">{a.name || a.username || platformLabel(a.platform)}</span>
                      <span className="text-xs text-muted-foreground">{platformLabel(a.platform)}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          {view ? (
            <Button variant="ghost" onClick={remove} disabled={busy} className="text-destructive hover:text-destructive">
              {confirmDelete ? 'Click again to delete' : 'Delete inbox'}
            </Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button onClick={save} pending={busy}>Save</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
