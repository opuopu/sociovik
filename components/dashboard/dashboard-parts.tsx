'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import {
  DASHBOARD_PARTS, DEFAULT_LAYOUT, hiddenPartsKey, layoutKey, layoutToSaved, movePart, parseHiddenParts, parseLayout,
  type DashboardLayout, type DashboardPart,
} from '@/lib/dashboard-stats';

// Storage can be blocked by the browser. The choice then lasts until the page is closed.
function readSaved(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function save(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* not saved */ }
}

function readLocal(userId: string): DashboardLayout {
  const saved = readSaved(layoutKey(userId));
  if (saved) {
    try { return parseLayout(JSON.parse(saved)); } catch { /* fall through */ }
  }
  // Before the layout existed only the hidden parts were kept.
  return { ...DEFAULT_LAYOUT, order: [...DEFAULT_LAYOUT.order], hidden: parseHiddenParts(readSaved(hiddenPartsKey(userId))) };
}

/**
 * Which parts of the dashboard this user sees, and in which order. `offered` are the parts that this dashboard has.
 * The choice is saved per user in the database. The browser keeps a copy, so the dashboard opens in the right shape
 * and still works if the database cannot be reached.
 */
export function useDashboardParts(offered: readonly DashboardPart[]) {
  const { user } = useAuth();
  const { role, canDo } = useWorkspace();
  const userId = user?.id ?? null;
  const [layout, setLayout] = useState<DashboardLayout | null>(null); // null until the saved layout is read
  const [dismissed, setDismissed] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false); // kept here so the dialog survives a re-mount of the button
  const latest = useRef(0);

  useEffect(() => {
    if (!userId) { setLayout(null); return; }
    let live = true;
    setLayout(readLocal(userId));
    (async () => {
      const { data, error } = await supabase.from('dashboard_layouts').select('widgets, onboarding_dismissed').eq('user_id', userId).maybeSingle();
      if (!live || error || !data) return; // no row yet, or not reachable: the copy of this browser stays
      const next = parseLayout(data.widgets);
      setLayout(next);
      setDismissed(!!data.onboarding_dismissed);
      save(layoutKey(userId), JSON.stringify(layoutToSaved(next)));
    })();
    return () => { live = false; };
  }, [userId]);

  const persist = useCallback(async (next: DashboardLayout, nextDismissed: boolean) => {
    if (!userId) return;
    save(layoutKey(userId), JSON.stringify(layoutToSaved(next)));
    const call = ++latest.current;
    const { error } = await supabase.from('dashboard_layouts').upsert(
      { user_id: userId, widgets: layoutToSaved(next), onboarding_dismissed: nextDismissed, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' },
    );
    if (call === latest.current) setSaveFailed(!!error);
  }, [userId]);

  const mayHave = (part: DashboardPart) => {
    if ((part === 'groups' || part === 'by_client') && role === 'client') return false; // clients do not see account groups
    if (part === 'checklist') return role !== 'client';
    if (part === 'inbox') return canDo('view_inbox');
    if (['chart', 'accounts', 'groups', 'summary', 'trends', 'by_account', 'by_client'].includes(part)) return canDo('view_analytics');
    if (part === 'workspace') return role !== 'content_creator';
    return true;
  };
  const order = layout?.order ?? DEFAULT_LAYOUT.order;
  const parts = order
    .filter((key) => offered.includes(key) && mayHave(key))
    .map((key) => DASHBOARD_PARTS.find((p) => p.key === key)!);
  const keys = parts.map((p) => p.key);
  const shows = (part: DashboardPart) => !!layout && !layout.hidden.includes(part) && keys.includes(part);

  const change = (next: DashboardLayout, nextDismissed = dismissed) => {
    setLayout(next);
    setDismissed(nextDismissed);
    void persist(next, nextDismissed);
  };

  const toggle = (part: DashboardPart) => {
    if (!layout) return;
    const showing = layout.hidden.includes(part);
    change(
      { ...layout, hidden: showing ? layout.hidden.filter((p) => p !== part) : [...layout.hidden, part] },
      part === 'checklist' ? !showing : dismissed,
    );
  };
  const move = (part: DashboardPart, direction: -1 | 1) => {
    if (!layout) return;
    change({ ...layout, order: movePart(layout.order, part, direction, keys) });
  };
  const reset = () => change({ order: [...DEFAULT_LAYOUT.order], hidden: [] }, false);
  // Closing the checklist hides it. "Edit dashboard" brings it back.
  const dismissChecklist = () => {
    if (layout && !layout.hidden.includes('checklist')) change({ ...layout, hidden: [...layout.hidden, 'checklist'] }, true);
  };

  return { parts, shows, toggle, move, reset, saveFailed, dismissChecklist, menuOpen, setMenuOpen };
}

export type DashboardParts = ReturnType<typeof useDashboardParts>;

/** "Edit dashboard": show or hide every part and put the parts in the order the user wants. */
export function DashboardPartsMenu({ parts, shows, toggle, move, reset, saveFailed, menuOpen, setMenuOpen }: DashboardParts) {
  return (
    <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <SlidersHorizontal className="mr-2 h-4 w-4" aria-hidden="true" />Edit dashboard
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit dashboard</DialogTitle>
          <DialogDescription>Choose what you see and move parts up or down. Only you see this layout.</DialogDescription>
        </DialogHeader>
        <ul className="divide-y divide-border/70 rounded-lg border border-border">
          {parts.map((part, i) => (
            <li key={part.key} className="flex items-center gap-3 px-3 py-2">
              <Checkbox id={`part-${part.key}`} checked={shows(part.key)} onCheckedChange={() => toggle(part.key)} />
              <label htmlFor={`part-${part.key}`} className="min-w-0 flex-1 cursor-pointer text-sm font-medium text-foreground">{part.label}</label>
              <Button variant="ghost" size="icon" className="h-10 w-10" disabled={i === 0} onClick={() => move(part.key, -1)} aria-label={`Move ${part.label} up`}>
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="icon" className="h-10 w-10" disabled={i === parts.length - 1} onClick={() => move(part.key, 1)} aria-label={`Move ${part.label} down`}>
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
        {saveFailed && <p role="alert" className="text-sm text-destructive">Your layout could not be saved to your account. It is kept in this browser.</p>}
        <DialogFooter>
          <Button variant="outline" onClick={reset}>Reset to default</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
