'use client';

import { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { PLATFORM_PUBLISH_CONFIG } from '@/lib/publish';
import type { WorkspaceAccount } from '@/lib/team-access';
import { filterPickerAccounts, moreMatchText, pickerView } from '@/lib/compose-plan';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

const ROWS = 50;
const row = 'flex min-h-10 w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';

/** Choose one account. A team can have over a thousand, so the list has a search and shows the first 50 matches. */
export function AccountFilter({ accounts, value, onChange, className }: {
  accounts: WorkspaceAccount[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const options = accounts.map((a) => ({ id: a.id, platform: a.platform, name: a.name || a.username || 'Account', handle: a.username }));
  const { rows, more } = pickerView(filterPickerAccounts(options, search, 'all'), ROWS);
  const chosen = options.find((o) => o.id === value);

  const choose = (id: string) => { onChange(id); setOpen(false); setSearch(''); };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" aria-label={`Account: ${chosen?.name ?? 'all'}`} className={cn('h-10 justify-between px-3 font-normal', className)}>
          <span className="truncate">{chosen?.name ?? 'All accounts'}</span>
          <ChevronDown className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={8} className="w-72 max-w-[calc(100vw-1rem)] p-2">
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search accounts" aria-label="Search accounts" className="mb-2 h-10" />
        <div className="max-h-64 overflow-y-auto scrollbar-thin">
          <button type="button" className={row} aria-pressed={!value} onClick={() => choose('')}>
            <span className="flex-1">All accounts</span>{!value && <Check className="h-4 w-4 text-primary" aria-hidden="true" />}
          </button>
          {rows.map((o) => (
            <button key={o.id} type="button" className={row} aria-pressed={o.id === value} onClick={() => choose(o.id)}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-foreground">{o.name}</span>
                <span className="block text-xs text-muted-foreground">{PLATFORM_PUBLISH_CONFIG[o.platform]?.label ?? o.platform}</span>
              </span>
              {o.id === value && <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />}
            </button>
          ))}
          {rows.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">No account matches.</p>}
          {more > 0 && <p className="px-2 py-2 text-xs text-muted-foreground">{moreMatchText(more)}</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}
