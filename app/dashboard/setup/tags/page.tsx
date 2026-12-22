'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useWorkspace } from '@/lib/workspace-context';
import { deleteTag, listTags, saveTag, type PostTag } from '@/lib/setup-data';
import { canManageSetup, TAG_COLOURS, TAG_NAME_MAX, textOn } from '@/lib/setup-rules';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { Skeleton } from '@/components/ux/skeleton';
import { ConfirmDelete, SearchBox, TagChip } from '@/components/publish/setup-parts';
import { Pencil, Plus, Search, Tag, Trash2 } from 'lucide-react';

function TagDialog({ workspaceId, tag, onClose }: { workspaceId: string; tag: PostTag | null; onClose: (saved: boolean) => void }) {
  const [name, setName] = useState(tag?.name ?? '');
  const [colour, setColour] = useState(tag?.colour ?? TAG_COLOURS[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [nameError, setNameError] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);
  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (saving) return;
    if (!name.trim()) { setNameError('Name is required'); nameRef.current?.focus(); return; }
    setSaving(true);
    const err = await saveTag(workspaceId, tag?.id ?? null, name, colour);
    setSaving(false);
    if (err) setError(err); else onClose(true);
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(false); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tag ? 'Edit tag' : 'New tag'}</DialogTitle>
          <DialogDescription>Tags help you sort and find posts.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} noValidate className="space-y-4">
          <div>
            <label htmlFor="tag-name" className="mb-1.5 block text-sm font-semibold text-foreground">Name</label>
            <Input id="tag-name" ref={nameRef} value={name} maxLength={TAG_NAME_MAX} className="h-10" placeholder="Summer sale"
              aria-invalid={!!nameError} aria-describedby={nameError ? 'tag-name-err' : undefined}
              onChange={(e) => { setName(e.target.value); setError(''); setNameError(''); }} />
            {nameError && <p id="tag-name-err" role="alert" className="mt-1 text-xs text-destructive">{nameError}</p>}
          </div>
          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold text-foreground">Colour</legend>
            <div className="flex flex-wrap gap-2">
              {TAG_COLOURS.map((c) => (
                <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={colour === c} onClick={() => setColour(c)}
                  className={`h-10 w-10 rounded-full border-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${colour === c ? 'border-foreground' : 'border-transparent'}`}
                  style={{ backgroundColor: c }} />
              ))}
            </div>
          </fieldset>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">Preview <TagChip tag={{ name: name.trim() || 'Tag', colour }} /></p>
          {error && <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{error}</p>}
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-10 flex-1" onClick={() => onClose(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" className="h-10 flex-1" pending={saving} disabled={saving}>{tag ? 'Save' : 'Create'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function TagsPage() {
  const { workspace, role, isOwner } = useWorkspace();
  const { toast } = useToast();
  const workspaceId = workspace?.id;
  const canManage = canManageSetup(role, isOwner);
  const [tags, setTags] = useState<PostTag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<PostTag | 'new' | null>(null);
  const [deleting, setDeleting] = useState<PostTag | null>(null);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    const r = await listTags(workspaceId);
    setError(r.error);
    if (r.data) setTags(r.data);
    setLoading(false);
  }, [workspaceId]);
  useEffect(() => { load(); }, [load]);

  const shown = tags.filter((t) => !search.trim() || t.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Post tags"
        description="Label posts, then filter All posts by tag."
        actions={canManage ? <Button onClick={() => setEditing('new')}><Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />New tag</Button> : undefined}
      />
      <div className="space-y-4">
        <SearchBox value={search} onChange={setSearch} label="Search tags" />
        {loading ? (
          <div className="space-y-2"><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /></div>
        ) : error ? (
          <ErrorState title="Could not load the tags" message={error} onRetry={load} />
        ) : tags.length === 0 ? (
          <EmptyState icon={Tag} title="No tags yet"
            description={canManage ? 'Add a tag, then pick it when you write a post.' : 'An admin or manager can add tags.'}
            actionLabel={canManage ? 'New tag' : undefined} onAction={canManage ? () => setEditing('new') : undefined} />
        ) : shown.length === 0 ? (
          <EmptyState icon={Search} title="No tag matches" description="Try another word." />
        ) : (
          <ul className="space-y-2">
            {shown.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg-card p-3 sm:px-4">
                <div className="min-w-0 flex-1"><TagChip tag={t} /></div>
                {canManage && (
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" className="h-10" onClick={() => setEditing(t)}><Pencil className="mr-1.5 h-4 w-4" aria-hidden="true" />Edit</Button>
                    <Button variant="outline" size="icon" className="h-10 w-10" aria-label={`Delete ${t.name}`} onClick={() => setDeleting(t)}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {editing && workspaceId && (
        <TagDialog workspaceId={workspaceId} tag={editing === 'new' ? null : editing}
          onClose={(saved) => { setEditing(null); if (saved) { toast({ title: 'Tag saved', variant: 'success' }); load(); } }} />
      )}
      {deleting && (
        <ConfirmDelete title={`Delete ${deleting.name}?`} description="It is taken off every post. The posts stay."
          run={() => deleteTag(deleting.id)}
          onClose={(done) => { setDeleting(null); if (done) { toast({ title: 'Tag deleted' }); load(); } }} />
      )}
    </PageContainer>
  );
}
