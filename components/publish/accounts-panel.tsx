'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { PLATFORM_PUBLISH_CONFIG } from '@/lib/publish';
import { filterPickerAccounts, isConnectedAccount, selectShown, type PickerAccount } from '@/lib/compose-plan';
import { supabase } from '@/lib/supabase';
import { listAccountGroups, type AccountGroup } from '@/lib/account-groups';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CheckCircle, Search } from 'lucide-react';

const FALLBACK_COLOR = 'hsl(var(--muted-foreground))';
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

export type PanelAccount = PickerAccount;

interface Section { key: string; title: string; color?: string; accounts: PanelAccount[] }

interface Props {
  workspaceId: string | null | undefined;
  groupsEnabled: boolean;
  accounts: PanelAccount[];
  selected: string[];
  onChange: (ids: string[], touchedId?: string) => void;
}

/**
 * Account list of the right panel. Group tab: accounts under their groups. Client tab: accounts under
 * the person who connected them. Search, network filter and select all work on both.
 */
export function AccountsPanel({ workspaceId, groupsEnabled, accounts, selected, onChange }: Props) {
  const [tab, setTab] = useState<'group' | 'client'>('group');
  const [search, setSearch] = useState('');
  const [platform, setPlatform] = useState('all');
  const [groups, setGroups] = useState<AccountGroup[]>([]);
  const [groupError, setGroupError] = useState<string | null>(null);
  // Clients: members with the role client and the accounts assigned to them (ADR-007).
  const [clientRows, setClientRows] = useState<{ client_id: string; client_name: string; account_id: string }[]>([]);
  const [clientError, setClientError] = useState<string | null>(null);
  useEffect(() => {
    if (!workspaceId || !groupsEnabled || tab !== 'client') return;
    let stale = false;
    supabase.rpc('list_client_accounts', { p_workspace_id: workspaceId }).then(({ data, error }) => {
      if (stale) return;
      setClientRows((data ?? []) as any[]);
      setClientError(error?.message ?? null);
    });
    return () => { stale = true; };
  }, [workspaceId, groupsEnabled, tab]);

  const loadGroups = useCallback(async () => {
    if (!workspaceId || !groupsEnabled) return;
    try {
      const r = await listAccountGroups(workspaceId);
      setGroups(r.groups);
      setGroupError(r.error);
    } catch (e: any) {
      setGroups([]);
      setGroupError(e?.message ?? 'Request failed');
    }
  }, [workspaceId, groupsEnabled]);
  useEffect(() => { loadGroups(); }, [loadGroups]);

  const platforms = useMemo(() => Array.from(new Set(accounts.map((a) => a.platform))).sort(), [accounts]);
  const matches = useMemo(() => filterPickerAccounts(accounts, search, platform), [accounts, search, platform]);

  const sections: Section[] = useMemo(() => {
    if (tab === 'client') {
      const byId = new Map(matches.map((a) => [a.id, a]));
      const by = new Map<string, Section>();
      for (const r of clientRows) {
        const a = byId.get(r.account_id);
        if (!a) continue;
        const sec = by.get(r.client_id) ?? { key: r.client_id, title: r.client_name, accounts: [] };
        sec.accounts.push(a);
        by.set(r.client_id, sec);
      }
      return Array.from(by.values());
    }
    const byId = new Map(matches.map((a) => [a.id, a]));
    const used = new Set<string>();
    const out: Section[] = [];
    for (const g of groups) {
      const list = g.accounts.map((ga) => byId.get(ga.id)).filter((a): a is PanelAccount => !!a);
      list.forEach((a) => used.add(a.id));
      if (list.length > 0) out.push({ key: g.id, title: g.name, color: g.color, accounts: list });
    }
    const rest = matches.filter((a) => !used.has(a.id));
    if (rest.length > 0) out.push({ key: 'none', title: out.length > 0 ? 'No group' : 'All accounts', accounts: rest });
    return out;
  }, [tab, matches, groups, clientRows]);

  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id], id);
  const sectionOn = (s: Section) => {
    const ids = s.accounts.filter(isConnectedAccount).map((a) => a.id);
    return ids.length > 0 && ids.every((id) => selected.includes(id));
  };
  const toggleSection = (s: Section) => {
    const ids = s.accounts.filter(isConnectedAccount).map((a) => a.id);
    onChange(sectionOn(s) ? selected.filter((id) => !ids.includes(id)) : Array.from(new Set([...selected, ...ids])));
  };
  const connectedMatches = matches.filter(isConnectedAccount);
  const allOn = connectedMatches.length > 0 && connectedMatches.every((a) => selected.includes(a.id));

  return (
    <div className="space-y-3">
      <Tabs value={tab} onValueChange={(v) => setTab(v as 'group' | 'client')}>
        <TabsList aria-label="Show accounts by">
          <TabsTrigger value="group">Group</TabsTrigger>
          <TabsTrigger value="client">Client</TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="flex flex-col gap-2">
        <div className="relative min-w-0">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search accounts" aria-label="Search accounts" className="h-11 pl-9" />
        </div>
        {platforms.length > 1 && (
          <Select value={platform} onValueChange={setPlatform}>
            <SelectTrigger className="h-11 w-full" aria-label="Filter by network"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All networks</SelectItem>
              {platforms.map((p) => <SelectItem key={p} value={p}>{PLATFORM_PUBLISH_CONFIG[p]?.label ?? p}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p role="status" className="text-sm text-muted-foreground">{selected.length} selected</p>
        <Button type="button" variant="outline" size="sm" disabled={connectedMatches.length === 0}
          onClick={() => onChange(allOn ? selected.filter((id) => !connectedMatches.some((a) => a.id === id)) : selectShown(selected, matches))}>
          {allOn ? 'Clear all' : `Select all ${connectedMatches.length}`}
        </Button>
        {selected.length > 0 && !allOn && <Button type="button" variant="ghost" size="sm" onClick={() => onChange([])}>Clear selection</Button>}
      </div>

      {tab === 'group' && groupError && (
        <p role="status" className="text-sm text-muted-foreground">
          Groups could not be loaded. You can still pick accounts. <button type="button" className="underline" onClick={loadGroups}>Retry</button>
        </p>
      )}
      {tab === 'group' && !groupError && groups.length === 0 && accounts.length > 0 && (
        <p className="text-sm text-muted-foreground">No groups yet. <Link href="/dashboard/accounts" className="font-medium text-primary underline">Create one on Accounts</Link></p>
      )}

      {tab === 'client' && clientError && <p role="alert" className="text-sm text-destructive">{clientError}</p>}
      {tab === 'client' && !clientError && clientRows.length === 0 && (
        <p className="text-sm text-muted-foreground">No client has accounts assigned yet.</p>
      )}

      {sections.length === 0 ? (
        <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">No account matches your search.</p>
      ) : (
        <div className="max-h-[28rem] space-y-4 overflow-y-auto pr-1">
          {sections.map((s) => (
            <section key={s.key} aria-label={s.title}>
              <button type="button" onClick={() => toggleSection(s)} aria-pressed={sectionOn(s)}
                className={`mb-1.5 flex min-h-10 w-full items-center gap-2 rounded-md px-2 text-left text-sm font-semibold text-foreground hover:bg-muted ${FOCUS}`}>
                {s.color && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} aria-hidden="true" />}
                <span className="min-w-0 flex-1 truncate">{s.title}</span>
                <span className="shrink-0 text-xs font-normal text-muted-foreground">{s.accounts.length}</span>
                {sectionOn(s) && <CheckCircle className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />}
              </button>
              <div className="grid grid-cols-1 gap-1.5">
                {s.accounts.map((acct) => {
                  const meta = PLATFORM_PUBLISH_CONFIG[acct.platform];
                  const on = selected.includes(acct.id);
                  const unhealthy = !isConnectedAccount(acct);
                  return (
                    <button key={acct.id} type="button" disabled={unhealthy} aria-pressed={on}
                      title={unhealthy ? `Account ${acct.connection_status}. Reconnect on the Accounts page.` : undefined}
                      onClick={() => toggle(acct.id)}
                      className={`flex min-h-11 w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-sm font-medium transition-colors ${FOCUS} ${unhealthy ? 'cursor-not-allowed border-dashed border-border bg-muted text-muted-foreground' : on ? 'border-primary bg-primary/10 text-foreground' : 'border-input text-foreground hover:border-accent-foreground/30 hover:bg-muted'}`}>
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: meta?.color ?? FALLBACK_COLOR }} aria-hidden="true" />
                      <span className="min-w-0 truncate">{acct.name || acct.handle}</span>
                      <span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground">{meta?.label?.split(' ')[0] ?? acct.platform}</span>
                      {unhealthy && <span className="shrink-0 text-xs font-semibold text-destructive">{acct.connection_status}</span>}
                      {on && <CheckCircle className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
