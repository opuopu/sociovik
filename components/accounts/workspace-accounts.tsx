'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PLATFORM_META } from '@/lib/social';
import {
  listWorkspaceAccounts, shareAccounts, unshareAccounts, removeAccounts,
  getAccountPauseInfo, setAccountPaused, renameAccount, countPendingPosts, type AccountPauseInfo,
} from '@/lib/team-access';
import {
  listAccountsTable, listAllWorkspaceUsers, getAccountUsage, usageText, shortId, nextSort, ariaSort, allowedAccountSort,
  type TableAccount, type AccountTableFilter, type AccountSort, type AccountUsage, type SortState, type PeopleKind,
} from '@/lib/org-users';
import { AccountPeopleDialog } from '@/components/accounts/account-people-dialog';
import { saveAccountGroup, type AccountGroup } from '@/lib/account-groups';
import { toCsv } from '@/lib/real-analytics';
import {
  PAGE_SIZE, NEEDS_RECONNECT, rangeLabel, pageCount, splitByAction, runInParts, growingLists, csvRows,
  type BulkAction,
} from '@/lib/account-list';
import { PinterestBoardPicker } from '@/components/accounts/pinterest-board-picker';
import { PlatformIcon } from '@/components/marketing/platforms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Spinner } from '@/components/ux/spinner';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { useToast } from '@/hooks/use-toast';
import {
  Globe, Search, RefreshCw, ExternalLink, XCircle, Lock, Users, Download, FolderPlus, ChevronLeft, ChevronRight,
  AlertCircle, Play, Pause, Pencil, ArrowDown, ArrowUp, ArrowUpDown,
} from 'lucide-react';

type WorkspaceAccount = TableAccount;

const STATUS_UI: Record<string, { label: string; variant: 'success' | 'warning' | 'destructive' | 'neutral' }> = {
  connected: { label: 'Connected', variant: 'success' },
  expired: { label: 'Needs reconnection', variant: 'warning' },
  error: { label: 'Error', variant: 'destructive' },
  pending: { label: 'Pending', variant: 'neutral' },
};

const ALL = 'all';
const platformLabel = (p: string) => PLATFORM_META[p]?.label ?? p;
const accountName = (a: WorkspaceAccount) => a.name || a.username || platformLabel(a.platform);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
const dateText = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN') : '');

const ACTION_TITLE: Record<BulkAction, string> = {
  group: 'Add to group',
  share: 'Share with team',
  private: 'Make private',
  disconnect: 'Disconnect',
};

interface Props {
  workspaceId: string;
  isAdmin: boolean; // owner or admin
  canGroup: boolean; // owner, admin or manager
  canConnect: boolean;
  groups: AccountGroup[];
  reconnecting: string | null; // account id while the sign-in page opens
  onReconnect: (a: WorkspaceAccount) => void;
  onConnect: () => void;
  onChanged: () => void; // the list changed: refresh the page counts
}

interface Member { id: string; name: string }

const STATUS_FILTERS: Record<string, { label: string; statuses: string[] }> = {
  connected: { label: 'Connected', statuses: ['connected'] },
  reconnect: { label: 'Needs reconnection', statuses: NEEDS_RECONNECT },
  pending: { label: 'Pending', statuses: ['pending'] },
};

const SORT_LABELS: Record<AccountSort, string> = {
  name: 'Name', platform: 'Platform', status: 'Status', team: 'Team members', clients: 'Clients',
  connected_by: 'Connected by', last_connected: 'Last connected', created: 'Date added',
};
const DESC_FIRST: AccountSort[] = ['team', 'clients', 'last_connected', 'created'];
const PART = 1000;

/** Every account that matches, for "select all". If one page fails there is an error and no partial list. */
async function listAllTable(workspaceId: string, filter: AccountTableFilter, sort: SortState<AccountSort>) {
  const all: TableAccount[] = [];
  for (;;) {
    const page = await listAccountsTable(workspaceId, filter, sort, PART, all.length);
    if (page.error) return { accounts: [] as TableAccount[], error: page.error };
    all.push(...page.accounts);
    if (page.accounts.length < PART) return { accounts: all, error: null };
  }
}

export function WorkspaceAccounts({
  workspaceId, isAdmin, canGroup, canConnect, groups, reconnecting, onReconnect, onConnect, onChanged,
}: Props) {
  const { toast } = useToast();

  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [platform, setPlatform] = useState(ALL);
  const [groupId, setGroupId] = useState(ALL);
  const [statusKey, setStatusKey] = useState(ALL);
  const needsReconnect = statusKey === 'reconnect';
  const setNeedsReconnect = (on: boolean) => setStatusKey(on ? 'reconnect' : ALL);
  const [memberId, setMemberId] = useState(ALL);
  const [clientId, setClientId] = useState(ALL);
  const [sort, setSort] = useState<SortState<AccountSort>>({ key: 'name', desc: false });
  const [clients, setClients] = useState<Member[]>([]);
  const [usage, setUsage] = useState<AccountUsage | null>(null);
  const [people, setPeople] = useState<{ account: { id: string; name: string }; kind: PeopleKind } | null>(null);
  const [page, setPage] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);

  const [rows, setRows] = useState<WorkspaceAccount[]>([]);
  const [total, setTotal] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<{ all: number; reconnect: number } | null>(null);
  const [members, setMembers] = useState<Member[]>([]);

  const [selected, setSelected] = useState<Map<string, WorkspaceAccount>>(new Map());
  const [selectingAll, setSelectingAll] = useState(false);
  const [pauseInfo, setPauseInfo] = useState<Map<string, AccountPauseInfo>>(new Map());
  const [playTarget, setPlayTarget] = useState<WorkspaceAccount | null>(null);
  const [pausing, setPausing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: BulkAction; accounts: WorkspaceAccount[] } | null>(null);
  const [targetGroup, setTargetGroup] = useState('');
  const [working, setWorking] = useState<{ done: number; of: number } | null>(null);

  const [renaming, setRenaming] = useState<{ account: WorkspaceAccount; name: string } | null>(null);
  const [savingName, setSavingName] = useState(false);
  // undefined while counting, null when the count failed.
  const [pendingPosts, setPendingPosts] = useState<number | null | undefined>(undefined);

  useEffect(() => {
    setPendingPosts(undefined);
    if (confirm?.kind !== 'disconnect') return;
    let live = true;
    const ids = splitByAction('disconnect', confirm.accounts, { canGroup }).allowed.map((a) => a.id);
    countPendingPosts(workspaceId, ids)
      .then((n) => { if (live) setPendingPosts(n); })
      .catch(() => { if (live) setPendingPosts(null); });
    return () => { live = false; };
  }, [confirm, workspaceId, canGroup]);

  const requestId = useRef(0);

  const filter: AccountTableFilter = useMemo(() => ({
    search,
    platforms: platform === ALL ? [] : [platform],
    groupIds: groupId === ALL ? [] : [groupId],
    statuses: STATUS_FILTERS[statusKey]?.statuses ?? [],
    memberId: isAdmin && memberId !== ALL ? memberId : null,
    clientId: isAdmin && clientId !== ALL ? clientId : null,
  }), [search, platform, groupId, statusKey, memberId, clientId, isAdmin]);
  const sortUsed = useMemo(() => ({ key: allowedAccountSort(sort.key, isAdmin), desc: sort.desc }), [sort, isAdmin]);

  // Debounce the search box.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch((prev) => {
        if (prev === searchText) return prev;
        setPage(0);
        setSelected(new Map());
        return searchText;
      });
    }, 300);
    return () => clearTimeout(t);
  }, [searchText]);

  // Load the page. An answer that is not the newest request is ignored.
  useEffect(() => {
    const id = ++requestId.current;
    setLoading(true);
    listAccountsTable(workspaceId, filter, sortUsed, PAGE_SIZE, page * PAGE_SIZE)
      .then((res) => {
        if (id !== requestId.current) return;
        setError(res.error);
        if (!res.error) { setRows(res.accounts); setTotal(res.total); setLoaded(true); }
      })
      .catch((e: any) => { if (id === requestId.current) setError(e?.message ?? 'Request failed'); })
      .finally(() => { if (id === requestId.current) setLoading(false); });
  }, [workspaceId, filter, sortUsed, page, reloadKey]);

  // Pause state of the accounts on this page.
  useEffect(() => {
    let live = true;
    getAccountPauseInfo(rows.map((r) => r.id)).then((m) => { if (live) setPauseInfo(m); }).catch(() => {});
    return () => { live = false; };
  }, [rows]);

  const isPaused = (a: WorkspaceAccount) => pauseInfo.get(a.id)?.posting_paused === true;

  const changePause = async (a: WorkspaceAccount, paused: boolean) => {
    setPausing(a.id);
    const err = await setAccountPaused(a.id, paused);
    setPausing(null);
    setPlayTarget(null);
    if (err) {
      toast({ title: paused ? 'Could not pause posting' : 'Could not resume posting', description: err, variant: 'destructive' });
      return;
    }
    toast({ title: paused ? 'Posting paused' : 'Posting resumed', description: paused ? 'Scheduled posts stay scheduled until you press Play.' : undefined, variant: 'success' });
    setPauseInfo(await getAccountPauseInfo(rows.map((r) => r.id)));
  };

  // Counts for the empty state and the reconnection notice.
  useEffect(() => {
    let live = true;
    Promise.all([
      listWorkspaceAccounts(workspaceId, {}, 1, 0),
      listWorkspaceAccounts(workspaceId, { statuses: NEEDS_RECONNECT }, 1, 0),
    ]).then(([a, r]) => {
      if (live && !a.error && !r.error) setSummary({ all: a.total, reconnect: r.total });
    }).catch(() => {});
    return () => { live = false; };
  }, [workspaceId, reloadKey]);

  // People for the team member and client filters, and the account limit (owner and admin).
  useEffect(() => {
    if (!isAdmin) { setMembers([]); setClients([]); setUsage(null); return; }
    let live = true;
    const named = (u: { user_id: string | null; name: string | null; email: string | null }) => ({ id: u.user_id as string, name: u.name || u.email || 'Team member' });
    listAllWorkspaceUsers(workspaceId, ['manager', 'content_creator']).then((r) => { if (live && !r.error) setMembers(r.users.map(named)); }).catch(() => {});
    listAllWorkspaceUsers(workspaceId, ['client']).then((r) => { if (live && !r.error) setClients(r.users.map(named)); }).catch(() => {});
    return () => { live = false; };
  }, [workspaceId, isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    let live = true;
    getAccountUsage(workspaceId).then((u) => { if (live) setUsage(u); }).catch(() => {});
    return () => { live = false; };
  }, [workspaceId, isAdmin, reloadKey]);

  const reload = () => { setReloadKey((k) => k + 1); onChanged(); };

  const change = (fn: () => void) => { fn(); setPage(0); setSelected(new Map()); };

  const groupNames = useMemo(() => new Map(groups.map((g) => [g.id, g.name])), [groups]);
  const groupById = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);
  const groupColor = (id: string) => groupById.get(id)?.color;

  const pages = pageCount(total);
  const selectedList = useMemo(() => Array.from(selected.values()), [selected]);
  const pageAllSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const filtering = search !== '' || platform !== ALL || groupId !== ALL || statusKey !== ALL || memberId !== ALL || clientId !== ALL;
  const sortBy = (key: AccountSort) => change(() => setSort((cur) => nextSort(cur, key, DESC_FIRST)));

  const toggle = (a: WorkspaceAccount) => setSelected((prev) => {
    const next = new Map(prev);
    if (next.has(a.id)) next.delete(a.id); else next.set(a.id, a);
    return next;
  });
  const togglePage = () => setSelected((prev) => {
    const next = new Map(prev);
    rows.forEach((r) => (pageAllSelected ? next.delete(r.id) : next.set(r.id, r)));
    return next;
  });

  const selectAllMatching = async () => {
    setSelectingAll(true);
    const res = await listAllTable(workspaceId, filter, sortUsed).catch((e: any) => ({ accounts: [] as WorkspaceAccount[], error: e?.message ?? 'Request failed' }));
    setSelectingAll(false);
    if (res.error) {
      toast({ title: 'Could not select all accounts', description: res.error, variant: 'destructive' });
      return;
    }
    setSelected(new Map(res.accounts.map((a) => [a.id, a])));
  };

  const exportCsv = (accounts: WorkspaceAccount[]) => {
    const csv = toCsv(csvRows(accounts, { groupNames, platformLabel, showAssigned: isAdmin }));
    const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `accounts-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const saveName = async () => {
    if (!renaming) return;
    setSavingName(true);
    const err = await renameAccount(workspaceId, renaming.account.id, renaming.name);
    setSavingName(false);
    if (err) {
      toast({ title: 'Could not rename the account', description: err, variant: 'destructive' });
      return;
    }
    setRenaming(null);
    setSelected(new Map());
    toast({ title: 'Account name saved', variant: 'success' });
    reload();
  };

  const open = (kind: BulkAction, accounts: WorkspaceAccount[]) => {
    setTargetGroup('');
    setConfirm({ kind, accounts });
  };

  const apply = async () => {
    if (!confirm) return;
    const { kind } = confirm;
    const { allowed } = splitByAction(kind, confirm.accounts, { canGroup });
    const ids = allowed.map((a) => a.id);
    if (ids.length === 0) return;
    setWorking({ done: 0, of: ids.length });
    const progress = (done: number) => setWorking({ done, of: ids.length });

    let result: { done: number; error: string | null };
    if (kind === 'group') {
      const g = groupById.get(targetGroup);
      if (!g) { setWorking(null); return; }
      // The save call replaces the member list, so it grows part by part.
      const existing = g.accounts.map((x) => x.id);
      const lists = growingLists(existing, ids);
      let done = 0;
      result = { done: 0, error: null };
      for (const list of lists) {
        const err = await saveAccountGroup(workspaceId, {
          id: g.id, name: g.name, description: g.description ?? '', color: g.color, accountIds: list,
        }).catch((e: any) => e?.message ?? 'Request failed');
        if (err) { result = { done, error: err }; break; }
        done = list.length - existing.length;
        progress(done);
        result = { done, error: null };
      }
    } else if (kind === 'share') {
      result = await runInParts(ids, (p) => shareAccounts(workspaceId, p), undefined, progress);
    } else if (kind === 'private') {
      result = await runInParts(ids, (p) => unshareAccounts(workspaceId, p), undefined, progress);
    } else {
      result = await runInParts(ids, (p) => removeAccounts(workspaceId, p), undefined, progress);
    }

    setWorking(null);
    setSelected(new Map());
    setConfirm(null);
    reload();
    if (result.error) {
      toast({
        title: `${ACTION_TITLE[kind]} stopped`,
        description: `${result.done} of ${ids.length} done. ${result.error}`,
        variant: 'destructive',
      });
    } else {
      const text: Record<BulkAction, string> = {
        group: 'added to the group', share: 'shared with the team', private: 'made private', disconnect: 'disconnected',
      };
      toast({ title: `${plural(result.done, 'account')} ${text[kind]}`, variant: 'success' });
    }
  };

  const bulk = useMemo(() => ({
    group: splitByAction('group', selectedList, { canGroup }),
    share: splitByAction('share', selectedList),
    private: splitByAction('private', selectedList),
    disconnect: splitByAction('disconnect', selectedList),
  }), [selectedList, canGroup]);

  // ── Confirm dialog text ────────────────────────────────────────────────────
  const split = confirm ? splitByAction(confirm.kind, confirm.accounts, { canGroup }) : null;
  const n = split?.allowed.length ?? 0;
  const canConfirm = n > 0 && !working && (confirm?.kind !== 'disconnect' || pendingPosts !== undefined) && (confirm?.kind !== 'group' || !!targetGroup);

  // ── Pieces ─────────────────────────────────────────────────────────────────
  const statusBadge = (a: WorkspaceAccount) => {
    const ui = STATUS_UI[a.connection_status ?? ''] ?? STATUS_UI.error;
    return <Badge variant={ui.variant}>{ui.label}</Badge>;
  };

  const groupChips = (a: WorkspaceAccount) => {
    const ids = a.group_ids.filter((g) => groupNames.has(g));
    if (ids.length === 0) return <span className="text-muted-foreground">None</span>;
    return (
      <span className="flex flex-wrap gap-1">
        {ids.slice(0, 2).map((g) => (
          <span key={g} className="inline-flex max-w-[9rem] items-center gap-1.5 truncate rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: groupColor(g) }} aria-hidden="true" />
            <span className="truncate">{groupNames.get(g)}</span>
          </span>
        ))}
        {ids.length > 2 && <span className="text-xs text-muted-foreground">+{ids.length - 2}</span>}
      </span>
    );
  };

  const identity = (a: WorkspaceAccount) => (
    <div className="flex min-w-0 items-center gap-3">
      <span className="relative shrink-0">
        <Avatar className="h-10 w-10">
          <AvatarImage src={a.avatar_url || undefined} alt="" referrerPolicy="no-referrer" className="object-cover" />
          <AvatarFallback className="bg-muted text-muted-foreground"><PlatformIcon platform={a.platform} className="h-5 w-5" /></AvatarFallback>
        </Avatar>
        <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border border-border bg-card" title={platformLabel(a.platform)}>
          <PlatformIcon platform={a.platform} className="h-3 w-3" />
          <span className="sr-only">{platformLabel(a.platform)}</span>
        </span>
      </span>
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium text-foreground">{accountName(a)}</span>
          {!a.is_shared && <Badge variant="neutral" className="shrink-0 gap-1"><Lock className="h-3 w-3" aria-hidden="true" />Private</Badge>}
          {isPaused(a) && <Badge variant="warning" className="shrink-0 gap-1"><Pause className="h-3 w-3" aria-hidden="true" />Paused</Badge>}
        </div>
        {a.username && <p className="truncate text-sm text-muted-foreground">@{a.username.replace(/^@+/, '')}</p>}
      </div>
    </div>
  );

  const actions = (a: WorkspaceAccount) => (
    <div className="flex flex-wrap items-center gap-1">
      {canConnect && (a.connection_status === 'expired' || a.connection_status === 'error') && (
        <Button size="sm" className="gap-1.5" onClick={() => onReconnect(a)} disabled={!!reconnecting} pending={reconnecting === a.id}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />Reconnect
        </Button>
      )}
      {a.is_mine && !a.is_shared && (
        <Button variant="outline" size="sm" onClick={() => open('share', [a])} aria-label={`Share ${accountName(a)} with team`}>
          Share with team
        </Button>
      )}
      {a.profile_url && (
        <Button variant="ghost" size="sm" className="gap-1.5" asChild>
          <a href={a.profile_url} target="_blank" rel="noopener noreferrer" aria-label={`View ${accountName(a)} on ${platformLabel(a.platform)}`}>
            <ExternalLink className="h-4 w-4" aria-hidden="true" />View
          </a>
        </Button>
      )}
      {a.is_mine && a.is_shared && (
        <Button variant="outline" size="sm" onClick={() => open('private', [a])} aria-label={`Make ${accountName(a)} private`}>
          Make private
        </Button>
      )}
      {a.can_manage && (
        <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => setRenaming({ account: a, name: accountName(a) })}
          aria-label={`Rename ${accountName(a)}`}>
          <Pencil className="h-4 w-4" aria-hidden="true" />Rename
        </Button>
      )}
      {a.can_manage && (
        <Button variant="ghost" size="sm" className="gap-1.5" pending={pausing === a.id} disabled={!!pausing}
          onClick={() => (isPaused(a) ? setPlayTarget(a) : changePause(a, true))}
          title={isPaused(a) ? 'Resume posting' : 'Pause posting'}
          aria-label={isPaused(a) ? `Resume posting for ${accountName(a)}` : `Pause posting for ${accountName(a)}`}>
          {isPaused(a) ? <><Play className="h-4 w-4" aria-hidden="true" />Play</> : <><Pause className="h-4 w-4" aria-hidden="true" />Pause</>}
        </Button>
      )}
      {a.can_manage && (
        <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground hover:bg-destructive-soft hover:text-destructive"
          onClick={() => open('disconnect', [a])} aria-label={`Disconnect ${accountName(a)}`}>
          <XCircle className="h-4 w-4" aria-hidden="true" />Disconnect
        </Button>
      )}
    </div>
  );

  const picker = (a: WorkspaceAccount) =>
    a.platform === 'pinterest' && a.connection_status === 'connected' && (a.is_mine || a.can_manage) ? (
      <PinterestBoardPicker accountId={a.id} boardId={a.board_name ? 'chosen' : undefined} boardName={a.board_name ?? undefined} onSaved={reload} />
    ) : null;

  // Count of people; owner and admins click it to see and change who can use the account.
  const peopleCount = (a: WorkspaceAccount, kind: PeopleKind) => {
    const n = kind === 'team' ? a.team_count : a.client_count;
    // Owner and admin may open the list for every account; others see only what they may manage.
    if (!isAdmin && !a.can_manage) return <span className="text-muted-foreground">Private</span>;
    const label = kind === 'team' ? plural(n ?? 0, 'team member') : plural(n ?? 0, 'client');
    return (
      <Button variant="ghost" size="sm" className="h-8 px-2 tabular-nums underline-offset-2 hover:underline"
        onClick={() => setPeople({ account: { id: a.id, name: accountName(a) }, kind })}
        aria-label={`${label} for ${accountName(a)}. Show or change`}>
        {(n ?? 0).toLocaleString('en-IN')}
      </Button>
    );
  };

  const sortHead = (key: AccountSort, label: string, className?: string) => (
    <TableHead className={className} aria-sort={ariaSort(sortUsed, key)}>
      <button type="button" onClick={() => sortBy(key)} className="-ml-1 inline-flex min-h-8 items-center gap-1 rounded px-1 font-medium hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {label}
        {sortUsed.key !== key ? <ArrowUpDown className="h-3.5 w-3.5 opacity-50" aria-hidden="true" />
          : sortUsed.desc ? <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />}
      </button>
    </TableHead>
  );

  const usageUi = usage ? usageText(usage) : null;

  // ── Render ─────────────────────────────────────────────────────────────────
  if (!loaded && loading) {
    return <div className="flex justify-center py-16"><Spinner label="Loading accounts" className="h-6 w-6" /></div>;
  }
  if (!loaded && error) {
    return <ErrorState title="Accounts could not be loaded" message={error} onRetry={reload} />;
  }
  if (loaded && !filtering && total === 0 && !error) {
    return (
      <EmptyState
        icon={Globe}
        title="No accounts yet"
        description={canConnect ? 'Connect a platform to start publishing from SocioVik.' : 'An admin can connect accounts or assign some to you.'}
        actionLabel={canConnect ? 'Connect your first account' : undefined}
        onAction={canConnect ? onConnect : undefined}
      />
    );
  }

  const showReconnectNotice = !!summary && summary.reconnect > 0 && !needsReconnect;
  const selectedCount = selected.size;

  return (
    <div>
      {usageUi && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Account limit</span>
          <Badge variant={usageUi.tone} aria-label={`Account limit: ${usageUi.text}`}>{usageUi.text}</Badge>
          {usage?.locked && <span className="text-xs text-destructive">Choose a plan to add accounts.</span>}
        </div>
      )}
      {showReconnectNotice && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-warning-soft p-3 text-sm text-warning" role="status">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{plural(summary!.reconnect, 'account')} {summary!.reconnect === 1 ? 'needs' : 'need'} reconnection.</span>
          <button type="button" className="font-medium underline underline-offset-2" onClick={() => change(() => setNeedsReconnect(true))}>
            Show {summary!.reconnect === 1 ? 'it' : 'them'}
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <div className="relative w-full lg:w-auto lg:min-w-[16rem] lg:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="Search by name or username"
            aria-label="Search accounts" className="h-10 pl-9" />
        </div>
        <Select value={platform} onValueChange={(v) => change(() => setPlatform(v))}>
          <SelectTrigger aria-label="Filter by platform" className="h-10 w-full sm:w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All platforms</SelectItem>
            {Object.keys(PLATFORM_META).map((p) => <SelectItem key={p} value={p}>{platformLabel(p)}</SelectItem>)}
          </SelectContent>
        </Select>
        {groups.length > 0 && (
          <Select value={groupId} onValueChange={(v) => change(() => setGroupId(v))}>
            <SelectTrigger aria-label="Filter by group" className="h-10 w-full sm:w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All groups</SelectItem>
              {groups.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <Select value={statusKey} onValueChange={(v) => change(() => setStatusKey(v))}>
          <SelectTrigger aria-label="Filter by status" className="h-10 w-full sm:w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Any status</SelectItem>
            {Object.entries(STATUS_FILTERS).map(([k, f]) => <SelectItem key={k} value={k}>{f.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {isAdmin && members.length > 0 && (
          <Select value={memberId} onValueChange={(v) => change(() => setMemberId(v))}>
            <SelectTrigger aria-label="Filter by team member" className="h-10 w-full sm:w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Any team member</SelectItem>
              {members.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        {isAdmin && clients.length > 0 && (
          <Select value={clientId} onValueChange={(v) => change(() => setClientId(v))}>
            <SelectTrigger aria-label="Filter by client" className="h-10 w-full sm:w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Any client</SelectItem>
              {clients.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <Select value={`${sortUsed.key}:${sortUsed.desc ? 'desc' : 'asc'}`}
          onValueChange={(v) => { const [k, d] = v.split(':'); change(() => setSort({ key: k as AccountSort, desc: d === 'desc' })); }}>
          <SelectTrigger aria-label="Sort accounts" className="h-10 w-full sm:w-48"><SelectValue /></SelectTrigger>
          <SelectContent>
            {(Object.keys(SORT_LABELS) as AccountSort[]).filter((k) => isAdmin || (k !== 'team' && k !== 'clients')).flatMap((k) => [
              <SelectItem key={`${k}:asc`} value={`${k}:asc`}>{SORT_LABELS[k]}, {DESC_FIRST.includes(k) ? 'low first' : 'A to Z'}</SelectItem>,
              <SelectItem key={`${k}:desc`} value={`${k}:desc`}>{SORT_LABELS[k]}, {DESC_FIRST.includes(k) ? 'high first' : 'Z to A'}</SelectItem>,
            ])}
          </SelectContent>
        </Select>
      </div>

      {/* Selection bar */}
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <label className="flex min-h-10 cursor-pointer items-center gap-2">
          <Checkbox checked={pageAllSelected} onCheckedChange={togglePage} disabled={rows.length === 0} aria-label="Select all accounts on this page" />
          <span className="text-muted-foreground" aria-live="polite">
            {selectedCount > 0 ? `${plural(selectedCount, 'account')} selected` : 'Select this page'}
          </span>
        </label>
        {pageAllSelected && total > rows.length && selectedCount < total && (
          <Button variant="outline" size="sm" onClick={selectAllMatching} pending={selectingAll}>
            Select all {total.toLocaleString('en-IN')} accounts
          </Button>
        )}
        {selectedCount > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Map())}>Clear selection</Button>
        )}
      </div>

      {selectedCount > 0 && (
        <div className="mb-3 rounded-lg border border-border bg-muted/50 p-3" role="group" aria-label="Actions for selected accounts">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => exportCsv(selectedList)}>
              <Download className="h-4 w-4" aria-hidden="true" />Export CSV
            </Button>
            {canGroup && (
              <Button variant="outline" size="sm" className="gap-1.5" disabled={bulk.group.allowed.length === 0 || groups.length === 0}
                onClick={() => open('group', selectedList)}>
                <FolderPlus className="h-4 w-4" aria-hidden="true" />Add to group ({bulk.group.allowed.length})
              </Button>
            )}
            <Button variant="outline" size="sm" className="gap-1.5" disabled={bulk.share.allowed.length === 0}
              onClick={() => open('share', selectedList)}>
              <Users className="h-4 w-4" aria-hidden="true" />Share with team ({bulk.share.allowed.length})
            </Button>
            <Button variant="outline" size="sm" className="gap-1.5" disabled={bulk.private.allowed.length === 0}
              onClick={() => open('private', selectedList)}>
              <Lock className="h-4 w-4" aria-hidden="true" />Make private ({bulk.private.allowed.length})
            </Button>
            <Button variant="outline" size="sm" className="gap-1.5 text-destructive" disabled={bulk.disconnect.allowed.length === 0}
              onClick={() => open('disconnect', selectedList)}>
              <XCircle className="h-4 w-4" aria-hidden="true" />Disconnect ({bulk.disconnect.allowed.length})
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            The number in brackets is how many of the selected accounts the action applies to. You are not allowed to use the other accounts for it.
          </p>
        </div>
      )}

      {error && (
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-muted p-3 text-sm" role="alert">
          <span className="text-muted-foreground">The list could not be refreshed. {error}</span>
          <Button variant="outline" size="sm" onClick={reload}>Retry</Button>
        </div>
      )}

      {rows.length === 0 ? (
        <p className="rounded-lg bg-muted p-4 text-sm text-muted-foreground">No accounts match these filters.</p>
      ) : (
        <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'} aria-busy={loading}>
          {/* Desktop table */}
          <div className="hidden overflow-x-auto rounded-xl border border-border/70 bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10"><span className="sr-only">Select</span></TableHead>
                  <TableHead>ID</TableHead>
                  {sortHead('name', 'Account')}
                  {sortHead('platform', 'Platform')}
                  {sortHead('status', 'Status')}
                  <TableHead>Groups</TableHead>
                  {isAdmin && sortHead('team', 'Team members')}
                  {isAdmin && sortHead('clients', 'Clients')}
                  {sortHead('connected_by', 'Last connected by')}
                  <TableHead className="text-right">Followers</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((a) => (
                  <TableRow key={a.id} data-state={selected.has(a.id) ? 'selected' : undefined}>
                    <TableCell>
                      <Checkbox checked={selected.has(a.id)} onCheckedChange={() => toggle(a)} aria-label={`Select ${accountName(a)}`} />
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground" title={a.id}>{shortId(a.id)}</TableCell>
                    <TableCell className="max-w-[16rem]">{identity(a)}{picker(a)}</TableCell>
                    <TableCell>
                      <span className="flex items-center gap-2"><PlatformIcon platform={a.platform} className="h-4 w-4" />{platformLabel(a.platform)}</span>
                    </TableCell>
                    <TableCell>{statusBadge(a)}</TableCell>
                    <TableCell className="max-w-[14rem]">{groupChips(a)}</TableCell>
                    {isAdmin && <TableCell>{peopleCount(a, 'team')}</TableCell>}
                    {isAdmin && <TableCell>{peopleCount(a, 'client')}</TableCell>}
                    <TableCell className="text-sm">
                      <p className="text-foreground">{a.connected_by_name ?? 'Unknown'}</p>
                      <p className="text-xs text-muted-foreground">{dateText(a.last_connected_at)}</p>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{a.followers ? a.followers.toLocaleString('en-IN') : '-'}</TableCell>
                    <TableCell>{actions(a)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Phone cards */}
          <ul className="space-y-3 md:hidden">
            {rows.map((a) => (
              <li key={a.id} className="rounded-xl border border-border/70 bg-card p-4 shadow-card">
                <div className="flex items-start gap-3">
                  <Checkbox className="mt-3" checked={selected.has(a.id)} onCheckedChange={() => toggle(a)} aria-label={`Select ${accountName(a)}`} />
                  <div className="min-w-0 flex-1">
                    {identity(a)}
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                      <span className="flex items-center gap-1.5"><PlatformIcon platform={a.platform} className="h-4 w-4" />{platformLabel(a.platform)}</span>
                      {statusBadge(a)}
                      {a.followers ? <span>{a.followers.toLocaleString('en-IN')} followers</span> : null}
                    </div>
                    <div className="mt-2 text-sm">{a.group_ids.length > 0 && groupChips(a)}</div>
                    {isAdmin && a.is_shared && (
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                        <span className="flex items-center gap-1">Team members {peopleCount(a, 'team')}</span>
                        <span className="flex items-center gap-1">Clients {peopleCount(a, 'client')}</span>
                      </div>
                    )}
                    <p className="mt-1 font-mono text-xs text-muted-foreground">ID {shortId(a.id)}</p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      Last connected by {a.connected_by_name ?? 'unknown'}{a.last_connected_at ? ` on ${dateText(a.last_connected_at)}` : ''}
                    </p>
                    {picker(a)}
                    <div className="-ml-2 mt-3">{actions(a)}</div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Paging */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground" aria-live="polite">{rangeLabel(page * PAGE_SIZE, rows.length, total)}</span>
        {total > PAGE_SIZE && (
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground">Page {page + 1} of {pages}</span>
            <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="Previous page">
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button variant="outline" size="sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)} aria-label="Next page">
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>

      {isAdmin && people && (
        <AccountPeopleDialog workspaceId={workspaceId} account={people.account} kind={people.kind}
          onClose={() => setPeople(null)} onSaved={reload} />
      )}

      {/* Rename */}
      <AlertDialog open={!!renaming} onOpenChange={(o) => { if (!o && !savingName) setRenaming(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rename account</AlertDialogTitle>
            <AlertDialogDescription>
              The name is used only in SocioVik. Nothing changes on the network. Leave it empty to use the network name again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input value={renaming?.name ?? ''} maxLength={80} aria-label="Account name"
            onChange={(e) => setRenaming((r) => (r ? { ...r, name: e.target.value } : r))}
            onKeyDown={(e) => { if (e.key === 'Enter' && !savingName) saveName(); }} />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={savingName}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); saveName(); }} disabled={savingName}>
              {savingName ? 'Saving' : 'Save'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Play confirmation */}
      <AlertDialog open={!!playTarget} onOpenChange={(o) => { if (!o && !pausing) setPlayTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Resume posting for {playTarget ? accountName(playTarget) : ''}?</AlertDialogTitle>
            <AlertDialogDescription>
              {(() => {
                const overdue = playTarget ? pauseInfo.get(playTarget.id)?.overdue_count ?? 0 : 0;
                return overdue > 0
                  ? `${plural(overdue, 'overdue post')} will go out at the next run, within about a minute.`
                  : 'No posts are overdue. New posts go out at their scheduled time.';
              })()}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!pausing}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); if (playTarget) changePause(playTarget, false); }} disabled={!!pausing}>
              {pausing ? 'Working' : 'Play'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirm dialog */}
      <AlertDialog open={!!confirm} onOpenChange={(o) => { if (!o && !working) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm?.kind === 'disconnect' && `Disconnect ${plural(n, 'account')}?`}
              {confirm?.kind === 'share' && `Share ${plural(n, 'account')} with the team?`}
              {confirm?.kind === 'private' && `Make ${plural(n, 'account')} private?`}
              {confirm?.kind === 'group' && `Add ${plural(n, 'account')} to a group`}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                {confirm?.kind === 'disconnect' && (
                  <>
                    <p>You are about to disconnect {plural(n, 'account')}. Posts that are already published stay.</p>
                    <p role="status" className={pendingPosts ? 'font-medium text-destructive' : undefined}>
                      {pendingPosts === undefined ? 'Checking for scheduled posts...'
                        : pendingPosts === null ? `Scheduled posts could not be counted. Any scheduled or queued post for ${n === 1 ? 'this account' : 'these accounts'} will lose its account and will not be published.`
                        : pendingPosts === 0 ? `No scheduled or queued posts use ${n === 1 ? 'this account' : 'these accounts'}.`
                        : `${plural(pendingPosts, 'scheduled or queued post')} ${pendingPosts === 1 ? 'uses' : 'use'} ${n === 1 ? 'this account' : 'these accounts'}. ${pendingPosts === 1 ? 'It will lose its account and will not be published.' : 'They will lose their account and will not be published.'}`}
                    </p>
                  </>
                )}
                {confirm?.kind === 'share' && (
                  <p>Admins and the people you assign can post with {n === 1 ? 'this account' : 'these accounts'}. They never see its password or access key.</p>
                )}
                {confirm?.kind === 'private' && (
                  <p>
                    Only you will see and use {n === 1 ? 'this account' : 'these accounts'}. {n === 1 ? 'It leaves' : 'They leave'} its groups and team assignments.
                    This is refused while a teammate has a post scheduled for {n === 1 ? 'it' : 'them'}.
                  </p>
                )}
                {confirm?.kind === 'group' && (
                  <div>
                    <p className="mb-2">Only shared accounts can be in a group. Accounts already in the group stay in it.</p>
                    <Select value={targetGroup} onValueChange={setTargetGroup}>
                      <SelectTrigger aria-label="Group" className="h-10"><SelectValue placeholder="Choose a group" /></SelectTrigger>
                      <SelectContent>
                        {groups.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {split && split.leftOut > 0 && (
                  <p className="font-medium text-foreground">
                    {plural(split.leftOut, 'selected account')} {split.leftOut === 1 ? 'is' : 'are'} left out because you are not allowed to do this to {split.leftOut === 1 ? 'it' : 'them'}.
                  </p>
                )}
                {n === 0 && <p className="font-medium text-foreground">None of the selected accounts can be used for this.</p>}
                {working && <p aria-live="polite">Working: {working.done.toLocaleString('en-IN')} of {working.of.toLocaleString('en-IN')} done.</p>}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!working}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); apply(); }}
              disabled={!canConfirm}
              className={confirm?.kind === 'disconnect' ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90' : undefined}
            >
              {working ? 'Working' : confirm ? (confirm.kind === 'disconnect' ? `Disconnect ${plural(n, 'account')}` : ACTION_TITLE[confirm.kind]) : ''}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
