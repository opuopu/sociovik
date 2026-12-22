'use client';

import { useEffect, useMemo, useState } from 'react';
import { useToast } from '@/hooks/use-toast';
import { listAccountPeople, setAccountPeople, directIds, type AccountPerson, type PeopleKind } from '@/lib/org-users';
import { roleLabel } from '@/lib/permissions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/ux/spinner';
import { Search } from 'lucide-react';

interface Props {
  workspaceId: string;
  account: { id: string; name: string } | null;
  kind: PeopleKind;
  onClose: () => void;
  onSaved: () => void;
}

const TITLE: Record<PeopleKind, string> = { team: 'Team members', client: 'Clients' };

/** Who can use one shared account, and direct assignments to change. Owner and admins only. */
export function AccountPeopleDialog({ workspaceId, account, kind, onClose, onSaved }: Props) {
  const { toast } = useToast();
  const [people, setPeople] = useState<AccountPerson[]>([]);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!account) return;
    let live = true;
    setState('loading'); setMessage(null); setSearch('');
    listAccountPeople(workspaceId, account.id, kind).then(({ people: rows, error }) => {
      if (!live) return;
      if (error) { setState('failed'); setMessage(error); return; }
      setPeople(rows);
      setTicked(new Set(rows.filter((r) => r.direct).map((r) => r.user_id)));
      setState('ready');
    });
    return () => { live = false; };
  }, [account, kind, workspaceId]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return people;
    return people.filter((p) => `${p.name ?? ''} ${p.email ?? ''}`.toLowerCase().includes(q));
  }, [people, search]);

  const toggle = (id: string) => setTicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const save = async () => {
    if (!account || busy || state !== 'ready') return;
    setBusy(true);
    const err = await setAccountPeople(workspaceId, account.id, kind, directIds(people, ticked));
    setBusy(false);
    if (err) { toast({ title: 'Could not save', description: err, variant: 'destructive' }); return; }
    toast({ title: `${TITLE[kind]} saved`, variant: 'success' });
    onSaved();
    onClose();
  };

  const reach = (p: AccountPerson) => p.direct || p.via_group || p.is_connector || ticked.has(p.user_id);
  const count = people.filter(reach).length;

  return (
    <Dialog open={account !== null} onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{TITLE[kind]}</DialogTitle>
          <DialogDescription className="break-words">
            {account?.name}. Tick who may use this account. Owner and admins can always use it.
          </DialogDescription>
        </DialogHeader>
        <div className="mt-2 space-y-3">
          {state === 'loading' && <div className="flex justify-center py-6"><Spinner label="Loading people" /></div>}
          {state === 'failed' && <p role="alert" className="text-sm text-destructive">{message}</p>}
          {state === 'ready' && (
            people.length === 0 ? (
              <p className="rounded-lg bg-muted p-4 text-sm text-muted-foreground">
                {kind === 'client' ? 'No clients in this workspace yet. Invite a client from Users.' : 'No team members in this workspace yet. Invite one from Users.'}
              </p>
            ) : (
              <>
                {people.length > 6 && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or email"
                      aria-label="Search people" className="h-10 pl-9" />
                  </div>
                )}
                <p className="text-sm text-muted-foreground" aria-live="polite">{count} of {people.length} can use it</p>
                <ul className="divide-y divide-border/70 rounded-xl border border-border/70">
                  {shown.map((p) => {
                    const id = `person-${p.user_id}`;
                    return (
                      <li key={p.user_id} className="flex items-start gap-3 px-3 py-3">
                        <Checkbox id={id} className="mt-0.5" checked={ticked.has(p.user_id)} disabled={busy} onCheckedChange={() => toggle(p.user_id)} />
                        <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
                          <span className="block truncate text-sm font-medium text-foreground">{p.name ?? p.email ?? 'Team member'}</span>
                          {p.name && p.email && <span className="block truncate text-xs text-muted-foreground">{p.email}</span>}
                          <span className="mt-1 flex flex-wrap gap-1">
                            <Badge variant="neutral">{roleLabel(p.role as any)}</Badge>
                            {p.via_group && <Badge variant="neutral">Through a group</Badge>}
                            {p.is_connector && <Badge variant="neutral">Connected it</Badge>}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                  {shown.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">Nobody matches.</li>}
                </ul>
                <p className="text-xs text-muted-foreground">
                  Access through a group or as the person who connected the account stays when you untick here. Change groups on the Groups tab.
                </p>
              </>
            )
          )}
          <div className="flex gap-3">
            <Button variant="outline" className="flex-1" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button className="flex-1" pending={busy} onClick={save} disabled={busy || state !== 'ready' || people.length === 0}>Save</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
