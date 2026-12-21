'use client';

import { useMemo, useState } from 'react';
import { PLATFORM_PUBLISH_CONFIG } from '@/lib/publish';
import {
  filterPickerAccounts, pickerView, moreMatchText, selectShown, chipView, isConnectedAccount, type PickerAccount,
} from '@/lib/compose-plan';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CheckCircle, Search, X } from 'lucide-react';

const FALLBACK_COLOR = 'hsl(var(--muted-foreground))';
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';
// Below this many accounts the search and filter would only add clutter.
const TOOLS_FROM = 8;

interface Props {
  accounts: PickerAccount[];
  selected: string[];
  onChange: (ids: string[], touchedId?: string) => void;
  /** One account at a time, for example when a post is added to a queue. */
  single?: boolean;
  idPrefix?: string;
}

/**
 * Account list for workspaces with many accounts: search, platform filter, a scroll box that
 * draws at most 200 rows, and chips so the selected accounts stay visible and removable.
 */
export function AccountPicker({ accounts, selected, onChange, single = false, idPrefix = 'picker' }: Props) {
  const [search, setSearch] = useState('');
  const [platform, setPlatform] = useState('all');

  const platforms = useMemo(() => Array.from(new Set(accounts.map((a) => a.platform))).sort(), [accounts]);
  const matches = useMemo(() => filterPickerAccounts(accounts, search, platform), [accounts, search, platform]);
  const { rows, more } = pickerView(matches);
  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const { chips, extra } = chipView(selected);
  const tools = accounts.length > TOOLS_FROM;

  const toggle = (id: string) => {
    if (single) { onChange(selected.includes(id) ? [] : [id], id); return; }
    onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id], id);
  };

  return (
    <div className="space-y-3">
      {tools && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search accounts" aria-label="Search accounts" className="h-11 pl-9" />
          </div>
          {platforms.length > 1 && (
            <Select value={platform} onValueChange={setPlatform}>
              <SelectTrigger className="h-11 w-full sm:w-48" aria-label="Filter by platform"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All platforms</SelectItem>
                {platforms.map((p) => <SelectItem key={p} value={p}>{PLATFORM_PUBLISH_CONFIG[p]?.label ?? p}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p id={`${idPrefix}-count`} role="status" className="text-sm text-muted-foreground">
          {selected.length} selected
          {tools && ` · ${matches.length} of ${accounts.length} accounts match`}
        </p>
        {!single && rows.length > 0 && (
          <Button type="button" variant="outline" size="sm" onClick={() => onChange(selectShown(selected, matches))}>
            Select all {matches.filter(isConnectedAccount).length} connected
          </Button>
        )}
        {!single && selected.length > 0 && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange([])}>Clear selection</Button>
        )}
      </div>

      {selected.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Selected accounts">
          {chips.map((id) => {
            const a = byId.get(id);
            const label = a?.name || a?.handle || 'Account';
            return (
              <li key={id}>
                <button type="button" onClick={() => toggle(id)} aria-label={`Remove ${label}`}
                  className={`flex min-h-9 max-w-full items-center gap-1.5 rounded-full border border-primary bg-primary/10 py-1 pl-3 pr-2 text-sm text-foreground ${FOCUS}`}>
                  <span className="min-w-0 truncate">{label}</span>
                  <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              </li>
            );
          })}
          {extra > 0 && <li className="flex min-h-9 items-center px-1 text-sm text-muted-foreground">+{extra}</li>}
        </ul>
      )}

      {rows.length === 0 ? (
        <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">No account matches your search.</p>
      ) : (
        <div role="group" aria-label="Accounts" aria-describedby={`${idPrefix}-count`}
          className="max-h-72 overflow-y-auto rounded-lg border border-border p-1.5">
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {rows.map((acct) => {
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
        </div>
      )}
      {more > 0 && <p className="text-sm text-muted-foreground" role="status">{moreMatchText(more)}</p>}
    </div>
  );
}
