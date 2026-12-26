'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { PLATFORM_PUBLISH_CONFIG } from '@/lib/publish';
import { NO_CALENDAR_FILTER, POST_TYPES, STATUS_GROUPS, toggleIn, type CalendarFilter } from '@/lib/calendar-tools';

export interface FilterOptions {
  accounts: { id: string; label: string }[];
  teams: { id: string; label: string }[];
  clients: { id: string; label: string }[];
  tags: { id: string; label: string }[];
}

type ListKey = 'accounts' | 'teams' | 'clients' | 'tags' | 'platforms' | 'statuses' | 'types';

function Section({ title, options, chosen, onChange, empty }: {
  title: string; options: { id: string; label: string }[]; chosen: string[]; onChange: (next: string[]) => void; empty?: string;
}) {
  const all = options.length > 0 && chosen.length === options.length;
  return (
    <fieldset className="border-b border-border/70 py-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <legend className="text-sm font-semibold text-foreground">{title}{chosen.length > 0 && <span className="ml-1.5 text-xs font-medium text-muted-foreground">{chosen.length} selected</span>}</legend>
        {options.length > 0 && (
          <div className="flex gap-1">
            <Button type="button" variant="ghost" size="sm" className="h-10 px-2 text-xs sm:h-8" onClick={() => onChange(options.map((o) => o.id))} disabled={all} aria-label={`Select all ${title.toLowerCase()}`}>Select all</Button>
            <Button type="button" variant="ghost" size="sm" className="h-10 px-2 text-xs sm:h-8" onClick={() => onChange([])} disabled={chosen.length === 0} aria-label={`Clear ${title.toLowerCase()}`}>Clear</Button>
          </div>
        )}
      </div>
      {options.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty ?? 'Nothing to choose yet.'}</p>
      ) : (
        <ul className="grid max-h-56 grid-cols-1 gap-x-4 overflow-y-auto sm:grid-cols-2">
          {options.map((o) => (
            <li key={o.id}>
              <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm text-foreground">
                <input type="checkbox" className="h-4 w-4 shrink-0 rounded border-input accent-primary" checked={chosen.includes(o.id)} onChange={() => onChange(toggleIn(chosen, o.id))} />
                <span className="truncate">{o.label}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

/** Filter panel of the calendar. Changes are held until Apply. */
export function CalendarFilterPanel({ open, onOpenChange, value, options, onApply }: {
  open: boolean; onOpenChange: (open: boolean) => void; value: CalendarFilter; options: FilterOptions; onApply: (next: CalendarFilter) => void;
}) {
  const [draft, setDraft] = useState<CalendarFilter>(value);
  useEffect(() => { if (open) setDraft(value); }, [open, value]);
  const set = (key: ListKey) => (next: string[]) => setDraft((d) => ({ ...d, [key]: next } as CalendarFilter));
  const platforms = Object.entries(PLATFORM_PUBLISH_CONFIG).map(([id, c]) => ({ id, label: c.label }));
  const statuses = [...STATUS_GROUPS.map((s) => ({ id: s.value as string, label: s.label })), { id: 'note', label: 'Notes' }];
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>Filter the calendar</SheetTitle>
          <SheetDescription>Leave a section empty to show everything in it.</SheetDescription>
        </SheetHeader>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          <Section title="Accounts" options={options.accounts} chosen={draft.accounts} onChange={set('accounts')} empty="No accounts are connected." />
          <Section title="Teams" options={options.teams} chosen={draft.teams} onChange={set('teams')} empty="There are no account groups yet." />
          <Section title="Clients" options={options.clients} chosen={draft.clients} onChange={set('clients')} empty="There are no clients in this workspace." />
          <Section title="Tags" options={options.tags} chosen={draft.tags} onChange={set('tags')} empty="There are no tags yet." />
          <Section title="Platforms" options={platforms} chosen={draft.platforms} onChange={set('platforms')} />
          <Section title="Status" options={statuses} chosen={draft.statuses} onChange={(next) => setDraft((d) => ({ ...d, statuses: next as CalendarFilter['statuses'] }))} />
          <Section title="Post type" options={POST_TYPES.map((t) => ({ id: t.value, label: t.label }))} chosen={draft.types} onChange={set('types')} />
        </div>
        <div className="flex flex-wrap justify-between gap-2 border-t border-border/70 pt-4">
          <Button type="button" variant="ghost" onClick={() => setDraft({ ...NO_CALENDAR_FILTER, search: draft.search })}>Clear all</Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="button" onClick={() => { onApply(draft); onOpenChange(false); }}>Apply</Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
