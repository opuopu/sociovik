'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { listAccountGroups, type AccountGroup } from '@/lib/account-groups';
import { Button } from '@/components/ui/button';

interface PickerAccount {
  id: string;
  connection_status?: string;
}

interface Props {
  workspaceId: string | null | undefined;
  enabled: boolean;
  accounts: PickerAccount[];
  selected: string[];
  onChange: (ids: string[]) => void;
}

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

/**
 * Group buttons above the account list. A group selects the accounts the user can
 * post to. Posting itself is not changed, and a failed load never blocks posting.
 */
export function GroupPicker({ workspaceId, enabled, accounts, selected, onChange }: Props) {
  const [groups, setGroups] = useState<AccountGroup[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState<{ groupId: string; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!workspaceId || !enabled) return;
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
  }, [workspaceId, enabled]);

  useEffect(() => { load(); }, [load]);

  // Only accounts the user owns, and that are connected, can be posted to.
  const postable = (g: AccountGroup) => {
    const mine = new Map(accounts.map((a) => [a.id, a]));
    return g.accounts
      .map((ga) => mine.get(ga.id))
      .filter((a): a is PickerAccount => !!a && (!a.connection_status || a.connection_status === 'connected'))
      .map((a) => a.id);
  };

  const allSelected = (ids: string[]) => ids.length > 0 && ids.every((id) => selected.includes(id));

  const click = (g: AccountGroup) => {
    const ids = postable(g);
    const left = g.accounts.length - ids.length;
    setNote(left > 0
      ? { groupId: g.id, text: `${left} of ${g.accounts.length} accounts are not connected by you or need to be reconnected` }
      : null);
    if (ids.length === 0) return;
    if (allSelected(ids)) onChange(selected.filter((id) => !ids.includes(id)));
    else onChange(Array.from(new Set([...selected, ...ids])));
  };

  if (!enabled || !workspaceId) return null;

  if (error) {
    return (
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" role="status">
        <span className="text-muted-foreground">Groups could not be loaded. You can still pick accounts below.</span>
        <Button variant="outline" size="sm" onClick={load} pending={loading}>Retry</Button>
      </div>
    );
  }

  if (groups.length === 0) return null;

  return (
    <div className="mb-4">
      <p id="compose-groups-label" className="mb-2 text-sm font-semibold text-foreground">Groups</p>
      <div className="flex flex-wrap gap-2" role="group" aria-labelledby="compose-groups-label">
        {groups.map((g) => {
          const ids = postable(g);
          const on = allSelected(ids);
          return (
            <button
              key={g.id}
              type="button"
              aria-pressed={on}
              onClick={() => click(g)}
              className={`flex min-h-11 max-w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm font-medium transition-colors ${FOCUS} ${on ? 'border-primary bg-primary/10 text-foreground' : 'border-input text-foreground hover:border-accent-foreground/30 hover:bg-muted'}`}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: g.color }} aria-hidden="true" />
              <span className="min-w-0 truncate">{g.name}</span>
              <span className="shrink-0 text-xs font-normal text-muted-foreground">{ids.length} of {g.accounts.length}</span>
            </button>
          );
        })}
      </div>
      {note && (
        <p className="mt-2 text-sm text-warning" role="status">
          {note.text}.{' '}
          <Link href="/dashboard/accounts" className="underline underline-offset-2">Open accounts</Link>
        </p>
      )}
    </div>
  );
}
