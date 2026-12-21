'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useWorkspace } from '@/lib/workspace-context';
import { PLATFORM_META } from '@/lib/social';
import {
  listAccountGroups, saveAccountGroup, setMyGroupAccounts, deleteAccountGroup,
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
import { MotionList } from '@/components/ux/motion-list';
import { Spinner } from '@/components/ux/spinner';
import { EmptyState } from '@/components/ux/states';
import { useToast } from '@/hooks/use-toast';
import { Plus, Pencil, Trash2, Search, FolderOpen } from 'lucide-react';

export interface OwnAccount {
  id: string;
  platform: string;
  account_username: string;
  account_display_name: string;
}

const MANAGE_ROLES = ['master_admin', 'admin', 'manager'];
const DEFAULT_COLOR = '#2563eb';
const HEX = /^#[0-9a-fA-F]{6}$/;
const PLATFORM_LABEL = (p: string) => PLATFORM_META[p]?.label ?? p;

const ownLabel = (a: OwnAccount) => a.account_display_name || a.account_username || PLATFORM_LABEL(a.platform);
const groupLabel = (a: GroupAccount) => a.name || a.username || PLATFORM_LABEL(a.platform);

function platformCounts(accounts: GroupAccount[]) {
  const counts = new Map<string, number>();
  accounts.forEach((a) => counts.set(a.platform, (counts.get(a.platform) ?? 0) + 1));
  return Array.from(counts.entries());
}

interface Props {
  /** Accounts the signed-in user connected. */
  accounts: OwnAccount[];
}

export function AccountGroups({ accounts }: Props) {
  const { workspace, role } = useWorkspace();
  const { toast } = useToast();
  const workspaceId = workspace?.id;
  const allowed = !!role && role !== 'client';
  const canManage = !!role && MANAGE_ROLES.includes(role);

  const [groups, setGroups] = useState<AccountGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<AccountGroup | 'new' | null>(null);
  const [deleting, setDeleting] = useState<AccountGroup | null>(null);
  const [deletePending, setDeletePending] = useState(false);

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

  // Clients never see groups, and no call is made for them.
  if (!allowed) return null;

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeletePending(true);
    const err = await deleteAccountGroup(deleting.id).catch((e: any) => e?.message ?? 'Request failed');
    setDeletePending(false);
    if (err) {
      toast({ title: 'Could not delete the group', description: err, variant: 'destructive' });
      return;
    }
    toast({ title: 'Group deleted', description: 'The accounts in it were kept.' });
    setDeleting(null);
    load();
  };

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
            : 'A manager or admin can create groups. You can then add your own accounts to them.'}
          actionLabel={canManage ? 'Create a group' : undefined}
          onAction={canManage ? () => setEditing('new') : undefined}
        />
      ) : (
        <MotionList className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {groups.map((g) => (
            <div key={g.id} className="rounded-xl border border-border/70 bg-card p-4 shadow-card sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: g.color }} aria-hidden="true" />
                  <h3 className="min-w-0 truncate text-base font-semibold text-foreground">{g.name}</h3>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {canManage ? (
                    <>
                      <Button variant="ghost" size="sm" className="gap-1.5 px-3" onClick={() => setEditing(g)} aria-label={`Edit ${g.name}`}>
                        <Pencil className="h-4 w-4" aria-hidden="true" />Edit
                      </Button>
                      <Button variant="ghost" size="sm" className="gap-1.5 px-3 text-muted-foreground hover:bg-destructive-soft hover:text-destructive"
                        onClick={() => setDeleting(g)} aria-label={`Delete ${g.name}`}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" />Delete
                      </Button>
                    </>
                  ) : (
                    <Button variant="outline" size="sm" onClick={() => setEditing(g)} aria-label={`Add or remove my accounts in ${g.name}`}>
                      Add or remove my accounts
                    </Button>
                  )}
                </div>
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
              {g.accounts.length > 0 && (
                <p className="mt-2 text-sm text-foreground/80">
                  <span className="sr-only">Accounts: </span>
                  {g.accounts.map(groupLabel).join(', ')}
                </p>
              )}
              <p className="mt-2 text-xs text-muted-foreground">{g.accounts.length} account{g.accounts.length === 1 ? '' : 's'}</p>
            </div>
          ))}
        </MotionList>
      )}

      {editing && workspaceId && (
        <GroupDialog
          key={editing === 'new' ? 'new' : editing.id}
          workspaceId={workspaceId}
          group={editing === 'new' ? null : editing}
          ownAccounts={accounts}
          canManage={canManage}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}

      <AlertDialog open={!!deleting} onOpenChange={(o) => { if (!o && !deletePending) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The group is removed for your whole team. The accounts in it are kept and stay connected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletePending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); confirmDelete(); }}
              disabled={deletePending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletePending ? 'Deleting' : 'Delete group'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

// ── Create, edit and "my accounts" dialog ─────────────────────────────────────
function GroupDialog({ workspaceId, group, ownAccounts, canManage, onClose, onSaved }: {
  workspaceId: string;
  group: AccountGroup | null;
  ownAccounts: OwnAccount[];
  canManage: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const ownIds = useMemo(() => new Set(ownAccounts.map((a) => a.id)), [ownAccounts]);
  const [name, setName] = useState(group?.name ?? '');
  const [description, setDescription] = useState(group?.description ?? '');
  const [color, setColor] = useState(group?.color ?? DEFAULT_COLOR);
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set((group?.accounts ?? []).filter((a) => ownIds.has(a.id)).map((a) => a.id)),
  );
  // Teammates' accounts: only removal is possible. Consent to add belongs to the owner.
  const [teammates, setTeammates] = useState<GroupAccount[]>(
    () => (group?.accounts ?? []).filter((a) => !ownIds.has(a.id)),
  );
  const [search, setSearch] = useState('');
  const [platform, setPlatform] = useState('all');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const platforms = useMemo(() => Array.from(new Set(ownAccounts.map((a) => a.platform))).sort(), [ownAccounts]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ownAccounts.filter((a) =>
      (platform === 'all' || a.platform === platform) &&
      (!q || `${a.account_display_name} ${a.account_username} ${PLATFORM_LABEL(a.platform)}`.toLowerCase().includes(q)));
  }, [ownAccounts, search, platform]);

  const allShownPicked = shown.length > 0 && shown.every((a) => picked.has(a.id));

  const toggle = (id: string) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const toggleShown = () => setPicked((prev) => {
    const next = new Set(prev);
    if (allShownPicked) shown.forEach((a) => next.delete(a.id));
    else shown.forEach((a) => next.add(a.id));
    return next;
  });

  const colorOk = HEX.test(color);
  const canSave = canManage ? !!name.trim() && colorOk : !!group;

  const save = async () => {
    setFormError('');
    setSaving(true);
    let err: string | null;
    try {
      if (canManage) {
        err = await saveAccountGroup(workspaceId, {
          id: group?.id ?? null,
          name,
          description,
          color,
          accountIds: [...Array.from(picked), ...teammates.map((t) => t.id)],
        });
      } else {
        err = await setMyGroupAccounts(group!.id, Array.from(picked));
      }
    } catch (e: any) {
      err = e?.message ?? 'Request failed';
    }
    setSaving(false);
    if (err) { setFormError(err); return; }
    toast({ title: canManage ? (group ? 'Group saved' : 'Group created') : 'Your accounts were updated', variant: 'success' });
    onSaved();
  };

  const title = !canManage ? `Add or remove my accounts${group ? `: ${group.name}` : ''}` : group ? 'Edit group' : 'New group';

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="px-4 pb-3 pt-5 sm:px-6">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Your team can see the name, followers and post results of accounts in a group.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4 sm:px-6">
          {canManage && (
            <>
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
            </>
          )}

          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-foreground">
                {canManage ? 'Your accounts in this group' : 'My accounts'}
                <span className="ml-2 text-xs font-normal text-muted-foreground">{picked.size} selected</span>
              </p>
              <Button type="button" variant="outline" size="sm" onClick={toggleShown} disabled={shown.length === 0}>
                {allShownPicked ? 'Clear shown' : 'Select all shown'}
              </Button>
            </div>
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

            {ownAccounts.length === 0 ? (
              <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
                You have no connected accounts yet. Connect one first, then add it here.
              </p>
            ) : shown.length === 0 ? (
              <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">No accounts match.</p>
            ) : (
              <ul className="max-h-64 divide-y divide-border overflow-y-auto rounded-lg border border-border" aria-label="Your accounts">
                {shown.map((a) => {
                  const id = `group-acct-${a.id}`;
                  return (
                    <li key={a.id}>
                      <label htmlFor={id} className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted">
                        <Checkbox id={id} checked={picked.has(a.id)} onCheckedChange={() => toggle(a.id)} />
                        <PlatformIcon platform={a.platform} className="h-4 w-4 shrink-0" />
                        <span className="min-w-0 flex-1 truncate font-medium text-foreground">{ownLabel(a)}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{PLATFORM_LABEL(a.platform)}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {canManage && teammates.length > 0 && (
            <div>
              <p className="mb-1 text-sm font-medium text-foreground">Teammates&apos; accounts in this group</p>
              <p className="mb-2 text-xs text-muted-foreground">
                Only the owner of an account can add it. You can remove it from this group.
              </p>
              <ul className="max-h-40 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                {teammates.map((t) => (
                  <li key={t.id} className="flex min-h-11 items-center gap-3 px-3 py-2 text-sm">
                    <PlatformIcon platform={t.platform} className="h-4 w-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate font-medium text-foreground">{groupLabel(t)}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{PLATFORM_LABEL(t.platform)}</span>
                    {(
                      <Button type="button" variant="ghost" size="sm" className="shrink-0 text-muted-foreground hover:text-destructive"
                        aria-label={`Remove ${groupLabel(t)} from this group`}
                        onClick={() => setTeammates((prev) => prev.filter((x) => x.id !== t.id))}>
                        Remove
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {formError && <p className="text-sm text-destructive" role="alert">{formError}</p>}
        </div>

        <DialogFooter className="gap-2 border-t border-border px-4 py-3 sm:px-6">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={save} disabled={!canSave} pending={saving}>
            {canManage ? (group ? 'Save group' : 'Create group') : 'Save my accounts'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
