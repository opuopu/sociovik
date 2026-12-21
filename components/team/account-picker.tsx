'use client';

import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { listWorkspaceAccounts, type WorkspaceAccount } from '@/lib/team-access';
import { listAccountGroups, type AccountGroup } from '@/lib/account-groups';
import { PLATFORMS } from '@/lib/ai-engine';

const MAX_ROWS = 200;

interface Props {
  workspaceId: string;
  accountIds: string[];
  groupIds: string[];
  onChange: (accountIds: string[], groupIds: string[]) => void;
  disabled?: boolean;
}

/** Picks accounts and groups. Asks the database for at most 200 rows, so 1,000+ accounts stay fast. */
export function AccountPicker({ workspaceId, accountIds, groupIds, onChange, disabled }: Props) {
  const [search, setSearch] = useState('');
  const [platform, setPlatform] = useState('all');
  const [groups, setGroups] = useState<AccountGroup[]>([]);
  const [accounts, setAccounts] = useState<WorkspaceAccount[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    let current = true;
    listAccountGroups(workspaceId).then((r) => { if (current && !r.error) setGroups(r.groups); });
    return () => { current = false; };
  }, [workspaceId]);

  useEffect(() => {
    const request = ++requestRef.current;
    setLoading(true);
    const timer = setTimeout(async () => {
      const r = await listWorkspaceAccounts(
        workspaceId, { search, platforms: platform === 'all' ? [] : [platform] }, MAX_ROWS, 0,
      );
      if (request !== requestRef.current) return;
      setAccounts(r.accounts); setTotal(r.total); setError(r.error); setLoading(false);
    }, 250);
    return () => clearTimeout(timer);
  }, [workspaceId, search, platform]);

  const term = search.trim().toLowerCase();
  const shownGroups = groups.filter((g) => !term || g.name.toLowerCase().includes(term));
  const shownAccounts = accounts.filter((a) => a.is_shared);
  const more = Math.max(0, total - accounts.length);

  const toggle = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));
  const allShown = shownAccounts.length > 0 && shownAccounts.every((a) => accountIds.includes(a.id));
  const selectAllShown = () => {
    const ids = shownAccounts.map((a) => a.id);
    onChange(allShown ? accountIds.filter((id) => !ids.includes(id)) : Array.from(new Set([...accountIds, ...ids])), groupIds);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            aria-label="Search accounts and groups"
            placeholder="Search accounts and groups"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
            disabled={disabled}
          />
        </div>
        <Select value={platform} onValueChange={setPlatform} disabled={disabled}>
          <SelectTrigger aria-label="Platform" className="sm:w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All platforms</SelectItem>
            {PLATFORMS.filter((p) => p.value !== 'general').map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {accountIds.length} {accountIds.length === 1 ? 'account' : 'accounts'} and {groupIds.length} {groupIds.length === 1 ? 'group' : 'groups'} selected
        </p>
        <Button type="button" variant="outline" size="sm" onClick={selectAllShown} disabled={disabled || shownAccounts.length === 0}>
          {allShown ? 'Clear all shown' : 'Select all shown'}
        </Button>
      </div>

      <div className="max-h-72 overflow-y-auto rounded-xl border border-border" role="group" aria-label="Accounts and groups">
        {error && <p role="alert" className="px-3 py-3 text-sm text-destructive">Could not load accounts: {error}</p>}
        {shownGroups.length > 0 && (
          <div className="border-b border-border/70">
            <p className="px-3 pt-2 text-xs font-medium text-muted-foreground">Groups</p>
            {shownGroups.map((g) => (
              <Row key={g.id} id={`grp-${g.id}`} checked={groupIds.includes(g.id)} disabled={disabled}
                onChange={(on) => onChange(accountIds, toggle(groupIds, g.id, on))}
                title={g.name} detail={`${g.accounts.length} ${g.accounts.length === 1 ? 'account' : 'accounts'}`} />
            ))}
          </div>
        )}
        <p className="px-3 pt-2 text-xs font-medium text-muted-foreground">Accounts</p>
        {loading && <p className="px-3 py-3 text-sm text-muted-foreground">Loading accounts...</p>}
        {!loading && !error && shownAccounts.length === 0 && (
          <p className="px-3 py-3 text-sm text-muted-foreground">No shared accounts match.</p>
        )}
        {shownAccounts.map((a) => (
          <Row key={a.id} id={`acc-${a.id}`} checked={accountIds.includes(a.id)} disabled={disabled}
            onChange={(on) => onChange(toggle(accountIds, a.id, on), groupIds)}
            title={a.name || a.username || 'Account'}
            detail={PLATFORMS.find((p) => p.value === a.platform)?.label ?? a.platform} />
        ))}
        {!loading && more > 0 && (
          <p className="border-t border-border/70 px-3 py-2 text-xs text-muted-foreground">
            {more} more match. Search or pick a platform to narrow the list.
          </p>
        )}
      </div>
    </div>
  );
}

function Row({ id, checked, disabled, onChange, title, detail }: {
  id: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void; title: string; detail: string;
}) {
  return (
    <div className="flex items-center gap-3 px-3 py-2 hover:bg-muted/50">
      <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={(c) => onChange(c === true)} />
      <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-sm">
        <span className="truncate text-foreground">{title}</span>
        <span className="flex-shrink-0 text-xs text-muted-foreground">{detail}</span>
      </label>
    </div>
  );
}
