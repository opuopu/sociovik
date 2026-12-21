'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useWorkspace } from '@/lib/workspace-context';
import { PLATFORM_META } from '@/lib/social';
import { listAllWorkspaceAccounts, type WorkspaceAccount } from '@/lib/team-access';
import { PAGE_SIZE, rangeLabel, pageCount } from '@/lib/account-list';
import {
  listAccountGroups, saveAccountGroup, deleteAccountGroup,
  type AccountGroup, type GroupAccount,
} from '@/lib/account-groups';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { PlatformIcon } from '@/components/marketing/platforms';
import { Spinner } from '@/components/ux/spinner';
import { EmptyState } from '@/components/ux/states';
import { useToast } from '@/hooks/use-toast';
import { Plus, Pencil, Trash2, Search, FolderOpen, ChevronLeft, ChevronRight } from 'lucide-react';

const MANAGE_ROLES = ['master_admin', 'admin', 'manager'];
const DEFAULT_COLOR = '#2563eb';
const HEX = /^#[0-9a-fA-F]{6}$/;
const PLATFORM_LABEL = (p: string) => PLATFORM_META[p]?.label ?? p;
const SHOWN_LIMIT = 200;

const accountLabel = (a: { name: string | null; username: string | null; platform: string }) =>
  a.name || a.username || PLATFORM_LABEL(a.platform);

function platformCounts(accounts: GroupAccount[]) {
  const counts = new Map<string, number>();
  accounts.forEach((a) => counts.set(a.platform, (counts.get(a.platform) ?? 0) + 1));
  return Array.from(counts.entries());
}

export function AccountGroups() {
  const { workspace, role } = useWorkspace();
  const { toast } = useToast();
  const workspaceId = workspace?.id;
  const allowed = !!role && role !== 'client';
  const canManage = !!role && MANAGE_ROLES.includes(role);

  const [groups, setGroups] = useState<AccountGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<AccountGroup | 'new' | null>(null);
  const [deleting, setDeleting] = useState<AccountGroup[] | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'name' | 'size'>('name');
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    if (!workspaceId || !allowed) return;
    setLoading(true);
    setError(null);
    try {
      const res = await listAccountGroups(workspaceId);
      setGroups(res.groups);
      setError(res.error);
    } catch (e: any) {
      setGroups([]);
      setError(e?.message ?? 'Request failed');
    } finally {
      setLoading(false);
    }
  }, [workspaceId, allowed]);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = groups.filter((g) => !q || g.name.toLowerCase().includes(q));
    return list.sort((a, b) => sort === 'size'
      ? b.accounts.length - a.accounts.length || a.name.localeCompare(b.name)
      : a.name.localeCompare(b.name));
  }, [groups, search, sort]);

  const pages = pageCount(filtered.length);
  const current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);

  // Clients never see groups, and no call is made for them.
  if (!allowed) return null;

  const toggle = (id: string) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const allVisiblePicked = visible.length > 0 && visible.every((g) => picked.has(g.id));
  const toggleVisible = () => setPicked((prev) => {
    const next = new Set(prev);
    visible.forEach((g) => (allVisiblePicked ? next.delete(g.id) : next.add(g.id)));
    return next;
  });

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeletePending(true);
    let done = 0;
    let err: string | null = null;
    // Each group goes through the same delete function, so the database checks the rights of each one.
    // A group that cannot be deleted does not stop the others.
    for (const g of deleting) {
      const e = await deleteAccountGroup(g.id).catch((x: any) => x?.message ?? 'Request failed');
      if (e) err = err ?? `${g.name}: ${e}`;
      else done += 1;
    }
    setDeletePending(false);
    if (err) {
      toast({
        title: 'Could not delete all groups',
        description: `${done} of ${deleting.length} deleted. ${err}`,
        variant: 'destructive',
      });
    } else {
      toast({ title: deleting.length === 1 ? 'Group deleted' : `${done} groups deleted`, description: 'The accounts in them were kept.' });
    }
    setDeleting(null);
    setPicked(new Set());
    load();
  };

  const pickedGroups = groups.filter((g) => picked.has(g.id));

  return (
    <section aria-labelledby="groups-heading">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="groups-heading" className="text-base font-semibold text-foreground">Account groups</h2>
          <p className="text-sm text-muted-foreground">
            Pick many accounts at once by platform, state, language or any name you choose.
          </p>
        </div>
        {canManage && !error && (
          <Button onClick={() => setEditing('new')}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />New group
          </Button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Spinner label="Loading groups" className="h-6 w-6" /></div>
      ) : error ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-muted p-4 text-sm" role="alert">
          <span className="text-muted-foreground">Groups could not be loaded. {error}</span>
          <Button variant="outline" size="sm" onClick={load}>Retry</Button>
        </div>
      ) : groups.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title="No groups yet"
          description={canManage
            ? 'Create a group, then pick it in the post composer to select all its accounts together.'
            : 'An admin or manager can create groups.'}
          actionLabel={canManage ? 'Create a group' : undefined}
          onAction={canManage ? () => setEditing('new') : undefined}
        />
      ) : (
        <>
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }}
                placeholder="Search groups" aria-label="Search groups" className="h-10 pl-9" />
            </div>
            <Select value={sort} onValueChange={(v) => setSort(v as 'name' | 'size')}>
              <SelectTrigger aria-label="Sort groups" className="h-10 sm:w-64"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="name">Sort by name</SelectItem>
                <SelectItem value="size">Sort by number of accounts</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {canManage && (
            <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
              <label className="flex min-h-10 cursor-pointer items-center gap-2">
                <Checkbox checked={allVisiblePicked} onCheckedChange={toggleVisible} disabled={visible.length === 0}
                  aria-label="Select all groups on this page" />
                <span className="text-muted-foreground">
                  {picked.size > 0 ? `${picked.size} selected` : 'Select all on this page'}
                </span>
              </label>
              {picked.size > 0 && (
                <Button variant="outline" size="sm" className="gap-1.5 text-destructive" onClick={() => setDeleting(pickedGroups)}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />Delete {picked.size} selected
                </Button>
              )}
            </div>
          )}

          {filtered.length === 0 ? (
            <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">No groups match.</p>
          ) : (
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {visible.map((g) => (
                <li key={g.id} className="rounded-xl border border-border/70 bg-card p-4 shadow-card sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {canManage && (
                        <Checkbox checked={picked.has(g.id)} onCheckedChange={() => toggle(g.id)} aria-label={`Select ${g.name}`} />
                      )}
                      <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: g.color }} aria-hidden="true" />
                      <h3 className="min-w-0 truncate text-base font-semibold text-foreground">{g.name}</h3>
                    </div>
                    {canManage && (
                      <div className="flex shrink-0 items-center gap-1">
                        <Button variant="ghost" size="sm" className="gap-1.5 px-3" onClick={() => setEditing(g)} aria-label={`Edit ${g.name}`}>
                          <Pencil className="h-4 w-4" aria-hidden="true" />Edit
                        </Button>
                        <Button variant="ghost" size="sm" className="gap-1.5 px-3 text-muted-foreground hover:bg-destructive-soft hover:text-destructive"
                          onClick={() => setDeleting([g])} aria-label={`Delete ${g.name}`}>
                          <Trash2 className="h-4 w-4" aria-hidden="true" />Delete
                        </Button>
                      </div>
                    )}
                  </div>
                  {g.description && <p className="mt-2 text-sm text-muted-foreground">{g.description}</p>}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {g.accounts.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No accounts in this group</p>
                    ) : platformCounts(g.accounts).map(([p, n]) => (
                      <span key={p} className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">
                        <PlatformIcon platform={p} className="h-3 w-3" />{PLATFORM_LABEL(p)} {n}
                      </span>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">{g.accounts.length} account{g.accounts.length === 1 ? '' : 's'}</p>
                </li>
              ))}
            </ul>
          )}

          {filtered.length > PAGE_SIZE && (
            <div className="mt-4 flex items-center justify-between gap-3 text-sm">
              <span className="text-muted-foreground">{rangeLabel(current * PAGE_SIZE, visible.length, filtered.length)}</span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={current === 0} onClick={() => setPage(current - 1)} aria-label="Previous page">
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button variant="outline" size="sm" disabled={current >= pages - 1} onClick={() => setPage(current + 1)} aria-label="Next page">
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {editing && workspaceId && canManage && (
        <GroupDialog
          key={editing === 'new' ? 'new' : editing.id}
          workspaceId={workspaceId}
          group={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}

      <AlertDialog open={!!deleting} onOpenChange={(o) => { if (!o && !deletePending) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleting?.length === 1 ? `Delete ${deleting[0].name}?` : `Delete ${deleting?.length ?? 0} groups?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleting?.length === 1 ? 'The group is' : 'The groups are'} removed for your whole team. The accounts in {deleting?.length === 1 ? 'it are' : 'them are'} kept and stay connected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletePending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); confirmDelete(); }}
              disabled={deletePending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletePending ? 'Deleting' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

// ── Create and edit dialog ────────────────────────────────────────────────────
function GroupDialog({ workspaceId, group, onClose, onSaved }: {
  workspaceId: string;
  group: AccountGroup | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [name, setName] = useState(group?.name ?? '');
  const [description, setDescription] = useState(group?.description ?? '');
  const [color, setColor] = useState(group?.color ?? DEFAULT_COLOR);
  const [picked, setPicked] = useState<Set<string>>(() => new Set((group?.accounts ?? []).map((a) => a.id)));
  const [options, setOptions] = useState<WorkspaceAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [platform, setPlatform] = useState('all');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const loadAccounts = useCallback(async () => {
    setLoadingAccounts(true);
    setLoadError(null);
    try {
      const res = await listAllWorkspaceAccounts(workspaceId);
      setOptions(res.accounts.filter((a) => a.is_shared));
      setLoadError(res.error);
    } catch (e: any) {
      setLoadError(e?.message ?? 'Request failed');
    } finally {
      setLoadingAccounts(false);
    }
  }, [workspaceId]);

  useEffect(() => { loadAccounts(); }, [loadAccounts]);

  const platforms = useMemo(() => Array.from(new Set(options.map((a) => a.platform))).sort(), [options]);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return options.filter((a) =>
      (platform === 'all' || a.platform === platform) &&
      (!q || `${a.name ?? ''} ${a.username ?? ''} ${PLATFORM_LABEL(a.platform)}`.toLowerCase().includes(q)));
  }, [options, search, platform]);
  const shown = matches.slice(0, SHOWN_LIMIT);

  const allMatchesPicked = matches.length > 0 && matches.every((a) => picked.has(a.id));

  const toggle = (id: string) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const toggleMatches = () => setPicked((prev) => {
    const next = new Set(prev);
    if (allMatchesPicked) matches.forEach((a) => next.delete(a.id));
    else matches.forEach((a) => next.add(a.id));
    return next;
  });

  const colorOk = HEX.test(color);
  const canSave = !!name.trim() && colorOk && !loadError && !loadingAccounts;

  const save = async () => {
    setFormError('');
    setSaving(true);
    let err: string | null;
    try {
      err = await saveAccountGroup(workspaceId, {
        id: group?.id ?? null, name, description, color, accountIds: Array.from(picked),
      });
    } catch (e: any) {
      err = e?.message ?? 'Request failed';
    }
    setSaving(false);
    if (err) { setFormError(err); return; }
    toast({ title: group ? 'Group saved' : 'Group created', variant: 'success' });
    onSaved();
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="px-4 pb-3 pt-5 sm:px-6">
          <DialogTitle>{group ? 'Edit group' : 'New group'}</DialogTitle>
          <DialogDescription>
            Your team can see the name, followers and post results of accounts in a group.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4 sm:px-6">
          <div>
            <Label htmlFor="group-name" className="mb-1.5 block text-sm font-medium">Name</Label>
            <Input id="group-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Delhi, Hindi, Instagram" className="h-10" />
          </div>
          <div>
            <Label htmlFor="group-description" className="mb-1.5 block text-sm font-medium">Description (optional)</Label>
            <Textarea id="group-description" value={description} maxLength={300} rows={2}
              onChange={(e) => setDescription(e.target.value)} />
            <p className="mt-1 text-xs text-muted-foreground">{description.length}/300</p>
          </div>
          <div>
            <Label htmlFor="group-color" className="mb-1.5 block text-sm font-medium">Colour</Label>
            <div className="flex items-center gap-2">
              <input id="group-color" type="color" value={colorOk ? color : DEFAULT_COLOR}
                onChange={(e) => setColor(e.target.value)}
                className="h-10 w-10 cursor-pointer rounded border border-input p-0.5" />
              <Input value={color} onChange={(e) => setColor(e.target.value)} maxLength={7}
                aria-label="Colour as hex code" aria-invalid={!colorOk} className="h-10 w-32 font-mono text-sm" />
            </div>
            {!colorOk && <p className="mt-1 text-xs text-destructive">Use a code like #2563eb</p>}
          </div>

          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-foreground">
                Accounts in this group
                <span className="ml-2 text-xs font-normal text-muted-foreground">{picked.size} selected</span>
              </p>
              <Button type="button" variant="outline" size="sm" onClick={toggleMatches} disabled={matches.length === 0}>
                {allMatchesPicked ? `Clear ${matches.length} matching` : `Select ${matches.length} matching`}
              </Button>
            </div>
            <p className="mb-2 text-xs text-muted-foreground">
              Only shared accounts can be in a group. To use a private account, share it with the team first on the accounts list.
            </p>
            <div className="mb-2 flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search accounts"
                  aria-label="Search accounts" className="h-10 pl-9" />
              </div>
              <Select value={platform} onValueChange={setPlatform}>
                <SelectTrigger aria-label="Filter by platform" className="h-10 sm:w-44"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All platforms</SelectItem>
                  {platforms.map((p) => <SelectItem key={p} value={p}>{PLATFORM_LABEL(p)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            {loadingAccounts ? (
              <div className="flex justify-center py-8"><Spinner label="Loading accounts" className="h-5 w-5" /></div>
            ) : loadError ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-muted p-3 text-sm" role="alert">
                <span className="text-muted-foreground">Accounts could not be loaded. {loadError}</span>
                <Button variant="outline" size="sm" onClick={loadAccounts}>Retry</Button>
              </div>
            ) : options.length === 0 ? (
              <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
                No shared accounts yet. Share an account with the team first.
              </p>
            ) : matches.length === 0 ? (
              <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">No accounts match.</p>
            ) : (
              <>
                <ul className="max-h-64 divide-y divide-border overflow-y-auto rounded-lg border border-border" aria-label="Shared accounts">
                  {shown.map((a) => {
                    const id = `group-acct-${a.id}`;
                    return (
                      <li key={a.id}>
                        <label htmlFor={id} className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted">
                          <Checkbox id={id} checked={picked.has(a.id)} onCheckedChange={() => toggle(a.id)} />
                          <PlatformIcon platform={a.platform} className="h-4 w-4 shrink-0" />
                          <span className="min-w-0 flex-1 truncate font-medium text-foreground">{accountLabel(a)}</span>
                          <span className="shrink-0 text-xs text-muted-foreground">{PLATFORM_LABEL(a.platform)}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
                {matches.length > shown.length && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Showing the first {shown.length} of {matches.length}. Search to narrow the list, or use Select {matches.length} matching.
                  </p>
                )}
              </>
            )}
          </div>

          {formError && <p className="text-sm text-destructive" role="alert">{formError}</p>}
        </div>

        <DialogFooter className="gap-2 border-t border-border px-4 py-3 sm:px-6">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={save} disabled={!canSave} pending={saving}>
            {group ? 'Save group' : 'Create group'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
