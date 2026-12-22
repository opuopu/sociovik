'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { checkSavedCaption, type SavedKind } from '@/lib/post-options';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ux/states';
import { useToast } from '@/hooks/use-toast';
import { BookmarkPlus, Trash2 } from 'lucide-react';

interface SavedItem {
  id: string;
  workspace_id: string | null;
  user_id: string;
  kind: SavedKind;
  name: string;
  text: string;
}

const KIND_LABEL: Record<SavedKind, string> = { caption: 'Caption', hashtag_group: 'Hashtag group' };

/** Compact picker: insert a saved caption or hashtag group, save the current text as one, delete your own. */
export function SavedCaptions({ userId, workspaceId, captionText, hashtagText, onInsert }: {
  userId: string;
  workspaceId: string;
  captionText: string;
  hashtagText: string;
  onInsert: (text: string, kind: SavedKind) => void;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<SavedItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<SavedKind>('caption');
  const [name, setName] = useState('');
  const [personal, setPersonal] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: err } = await supabase.from('saved_captions')
      .select('id, workspace_id, user_id, kind, name, text')
      .or(`workspace_id.eq.${workspaceId},and(workspace_id.is.null,user_id.eq.${userId})`)
      .order('name', { ascending: true })
      .limit(200);
    setLoading(false);
    if (err) { setError(`Could not load saved text: ${err.message}`); return; }
    setItems((data ?? []) as SavedItem[]);
  }, [workspaceId, userId]);

  useEffect(() => { if (open) load(); }, [open, load]);

  const textToSave = kind === 'caption' ? captionText : hashtagText;

  const save = async () => {
    const problem = checkSavedCaption(name, textToSave);
    if (problem) { toast({ title: 'Cannot save', description: problem, variant: 'destructive' }); return; }
    setSaving(true);
    const { error: err } = await supabase.from('saved_captions').insert({
      workspace_id: personal ? null : workspaceId,
      user_id: userId,
      kind,
      name: name.trim(),
      text: textToSave.trim(),
    });
    setSaving(false);
    if (err) { toast({ title: 'Could not save', description: err.message, variant: 'destructive' }); return; }
    setName('');
    toast({ title: 'Saved', variant: 'success' });
    load();
  };

  const remove = async (item: SavedItem) => {
    const { data, error: err } = await supabase.from('saved_captions').delete().eq('id', item.id).eq('user_id', userId).select('id');
    if (err || !data?.length) {
      toast({ title: 'Could not delete', description: err?.message ?? 'You can only delete your own saved text.', variant: 'destructive' });
      return;
    }
    setItems((prev) => prev.filter((i) => i.id !== item.id));
  };

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        <BookmarkPlus className="mr-2 h-4 w-4" aria-hidden="true" />Saved text
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>Saved captions and hashtag groups</DialogTitle></DialogHeader>

          <div className="space-y-3 rounded-lg bg-muted p-3">
            <p className="text-sm font-semibold text-foreground">Save the current text</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
              <Select value={kind} onValueChange={(v) => setKind(v as SavedKind)}>
                <SelectTrigger className="h-11" aria-label="What to save"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="caption">Caption</SelectItem>
                  <SelectItem value="hashtag_group">Hashtag group</SelectItem>
                </SelectContent>
              </Select>
              <Input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} aria-label="Name" placeholder="Name, e.g. Sale launch" className="bg-background" />
            </div>
            <p className="line-clamp-2 break-words text-xs text-muted-foreground">
              {textToSave.trim() || (kind === 'caption' ? 'Write some content first.' : 'Add some hashtags first.')}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm text-foreground">
                <input type="checkbox" checked={personal} onChange={(e) => setPersonal(e.target.checked)} className="h-4 w-4" />
                Only for me
              </label>
              <Button type="button" onClick={save} pending={saving} disabled={saving}>Save</Button>
            </div>
          </div>

          {error ? (
            <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{error}</p>
          ) : loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : items.length === 0 ? (
            <EmptyState icon={BookmarkPlus} title="Nothing saved yet" />
          ) : (
            <ul className="max-h-[40dvh] divide-y divide-border/70 overflow-y-auto">
              {items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 py-3 pr-1 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                      <span className="truncate">{item.name}</span>
                      <Badge variant="neutral">{KIND_LABEL[item.kind]}</Badge>
                      {!item.workspace_id && <Badge variant="neutral">Only me</Badge>}
                    </p>
                    <p className="mt-0.5 truncate text-sm text-muted-foreground">{item.text}</p>
                  </div>
                  <Button type="button" variant="outline" className="shrink-0" onClick={() => { onInsert(item.text, item.kind); setOpen(false); }}>Use</Button>
                  {item.user_id === userId && (
                    <Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label={`Delete ${item.name}`} onClick={() => remove(item)}>
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
