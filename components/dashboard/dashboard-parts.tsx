'use client';

import { useCallback, useEffect, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { DASHBOARD_PARTS, hiddenPartsKey, parseHiddenParts, togglePart, type DashboardPart } from '@/lib/dashboard-stats';

// Storage can be blocked by the browser. The choice then lasts until the page is closed.
function readSaved(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function save(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* not saved */ }
}

/** Which parts of the dashboard this user sees. `offered` are the parts that this dashboard has. */
export function useDashboardParts(offered: readonly DashboardPart[]) {
  const { user } = useAuth();
  const { role, canDo } = useWorkspace();
  const key = user ? hiddenPartsKey(user.id) : null;
  const [hidden, setHidden] = useState<DashboardPart[] | null>(null); // null until the saved list is read

  useEffect(() => { setHidden(key ? parseHiddenParts(readSaved(key)) : null); }, [key]);

  const toggle = useCallback((part: DashboardPart) => {
    if (!key || !hidden) return;
    const next = togglePart(hidden, part);
    setHidden(next);
    save(key, JSON.stringify(next));
  }, [key, hidden]);

  const mayHave = (part: DashboardPart) => {
    if (part === 'groups' && role === 'client') return false; // clients do not see account groups
    if (part === 'chart' || part === 'accounts' || part === 'groups') return canDo('view_analytics');
    if (part === 'workspace') return role !== 'content_creator';
    return true;
  };
  const parts = DASHBOARD_PARTS.filter((p) => offered.includes(p.key) && mayHave(p.key));
  const shows = (part: DashboardPart) => hidden !== null && !hidden.includes(part) && parts.some((p) => p.key === part);

  return { parts, shows, toggle };
}

export type DashboardParts = ReturnType<typeof useDashboardParts>;

export function DashboardPartsMenu({ parts, shows, toggle }: DashboardParts) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">
          <SlidersHorizontal className="mr-2 h-4 w-4" aria-hidden="true" />Show or hide
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-2rem)]">
        <DropdownMenuLabel>Parts of the dashboard</DropdownMenuLabel>
        {parts.map((part) => (
          <DropdownMenuCheckboxItem
            key={part.key}
            checked={shows(part.key)}
            onCheckedChange={() => toggle(part.key)}
            onSelect={(e) => e.preventDefault()} // stays open, so more than one can be changed
          >
            {part.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
