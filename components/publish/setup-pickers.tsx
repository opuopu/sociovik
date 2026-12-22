'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { listFields, listGroups, listTags, saveTag, type CustomField, type MentionGroup, type PostTag } from '@/lib/setup-data';
import { MAX_TAGS_PER_POST, mentionText, placeholder, TAG_COLOURS, TAG_NAME_MAX } from '@/lib/setup-rules';
import { Input } from '@/components/ui/input';
import { TagChip } from '@/components/publish/setup-parts';
import { AtSign, Braces } from 'lucide-react';

type Load<T> = { items: T[]; error: string | null; loaded: boolean };

/** Loads one list the first time `open` becomes true. */
function useLazyList<T>(open: boolean, load: () => Promise<{ data: T[] | null; error: string | null }>): Load<T> & { reload: () => void } {
  const [state, setState] = useState<Load<T>>({ items: [], error: null, loaded: false });
  const run = useCallback(async () => {
    const r = await load();
    setState({ items: r.data ?? [], error: r.error, loaded: true });
  }, [load]);
  useEffect(() => { if (open && !state.loaded) run(); }, [open, state.loaded, run]);
  return { ...state, reload: () => setState((s) => ({ ...s, loaded: false })) };
}

function Row({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="flex min-h-10 w-full items-center rounded-md px-2 text-left text-sm text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {children}
    </button>
  );
}

/** "Insert field": puts {{key}} into the text. Each account posts its own value. */
export function FieldPicker({ workspaceId, onPick }: { workspaceId: string; onPick: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const load = useCallback(() => listFields(workspaceId), [workspaceId]);
  const { items, error, loaded } = useLazyList<CustomField>(open, load);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-10"><Braces className="mr-1.5 h-4 w-4" aria-hidden="true" />Insert field</Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-2">
        {!loaded ? <p className="p-2 text-sm text-muted-foreground">Loading…</p>
          : error ? <p role="alert" className="p-2 text-sm text-destructive">{error}</p>
          : items.length === 0 ? (
            <p className="p-2 text-sm text-muted-foreground">No custom fields yet. <Link href="/dashboard/setup/custom-fields" className="font-medium text-primary underline">Add one</Link></p>
          ) : (
            <ul className="max-h-60 overflow-y-auto">
              {items.map((f) => <li key={f.id}><Row onClick={() => { onPick(placeholder(f.key)); setOpen(false); }}><span className="truncate font-mono">{placeholder(f.key)}</span></Row></li>)}
            </ul>
          )}
      </PopoverContent>
    </Popover>
  );
}

/** "Mention group": inserts the handles of a group for the networks of the chosen accounts. */
export function MentionPicker({ workspaceId, platforms, onPick }: { workspaceId: string; platforms: string[]; onPick: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const load = useCallback(() => listGroups(workspaceId), [workspaceId]);
  const { items, error, loaded } = useLazyList<MentionGroup>(open, load);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-10"><AtSign className="mr-1.5 h-4 w-4" aria-hidden="true" />Mention group</Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-2">
        {!loaded ? <p className="p-2 text-sm text-muted-foreground">Loading…</p>
          : error ? <p role="alert" className="p-2 text-sm text-destructive">{error}</p>
          : items.length === 0 ? (
            <p className="p-2 text-sm text-muted-foreground">No mention groups yet. <Link href="/dashboard/setup/mention-groups" className="font-medium text-primary underline">Add one</Link></p>
          ) : (
            <>
              {platforms.length === 0 && <p className="p-2 pb-1 text-xs text-muted-foreground">Choose accounts first to add the right handles.</p>}
              <ul className="max-h-60 overflow-y-auto">
                {items.map((g) => {
                  const text = mentionText(g.handles, platforms);
                  return (
                    <li key={g.id}>
                      <Row onClick={() => { if (text) { onPick(text); setOpen(false); } }}>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{g.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">{text || (platforms.length ? 'No handles for these networks' : '')}</span>
                        </span>
                      </Row>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
      </PopoverContent>
    </Popover>
  );
}

/** Pick up to ten tags for the post. */
/** Tick tags for the post. People who may manage setup can add a new tag here too. */
export function TagPicker({ workspaceId, value, onChange, canCreate = false }: {
  workspaceId: string; value: string[]; onChange: (ids: string[]) => void; canCreate?: boolean;
}) {
  const [tags, setTags] = useState<PostTag[] | null>(null);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  useEffect(() => {
    let stale = false;
    listTags(workspaceId).then((r) => { if (stale) return; if (r.error) setError(r.error); else setTags(r.data); });
    return () => { stale = true; };
  }, [workspaceId]);
  const full = value.length >= MAX_TAGS_PER_POST;
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : full ? value : [...value, id]);
  const create = async () => {
    const n = name.trim();
    if (!n || saving) return;
    const existing = tags?.find((t) => t.name.toLowerCase() === n.toLowerCase());
    if (existing) { if (!value.includes(existing.id)) toggle(existing.id); setName(''); return; }
    setSaving(true);
    setSaveError('');
    const err = await saveTag(workspaceId, null, n, TAG_COLOURS[(tags?.length ?? 0) % TAG_COLOURS.length]);
    const r = err ? null : await listTags(workspaceId);
    setSaving(false);
    if (err) { setSaveError(err); return; }
    if (r?.data) {
      setTags(r.data);
      const made = r.data.find((t) => t.name.toLowerCase() === n.toLowerCase());
      if (made && !full) onChange([...value, made.id]);
    }
    setName('');
  };
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <p id="compose-tags-label" className="text-sm font-semibold text-foreground">Tags</p>
        <Link href="/dashboard/setup/tags" className="text-xs font-medium text-muted-foreground underline hover:text-foreground">Manage tags</Link>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p>
        : tags === null ? <p className="text-sm text-muted-foreground">Loading…</p>
        : tags.length === 0 ? <p className="text-sm text-muted-foreground">No tags yet.{canCreate ? ' Add one below.' : ''}</p>
        : (
          <div role="group" aria-labelledby="compose-tags-label" className="flex flex-wrap gap-2">
            {tags.map((t) => {
              const on = value.includes(t.id);
              return (
                <button key={t.id} type="button" aria-pressed={on} onClick={() => toggle(t.id)}
                  className={`flex min-h-10 items-center rounded-full border-2 px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${on ? 'border-foreground' : 'border-transparent opacity-70 hover:opacity-100'}`}>
                  <TagChip tag={t} />
                </button>
              );
            })}
          </div>
        )}
      {canCreate && tags !== null && !error && (
        <div className="mt-2 flex items-center gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={TAG_NAME_MAX} placeholder="New tag" aria-label="New tag name"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); create(); } }} className="h-10 min-w-0 flex-1 sm:max-w-xs" />
          <Button type="button" variant="outline" className="h-10" onClick={create} pending={saving} disabled={!name.trim()}>Add tag</Button>
        </div>
      )}
      {saveError && <p role="alert" className="mt-1.5 text-sm text-destructive">{saveError}</p>}
    </div>
  );
}
