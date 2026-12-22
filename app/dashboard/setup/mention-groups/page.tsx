'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useWorkspace } from '@/lib/workspace-context';
import { PLATFORM_PUBLISH_CONFIG } from '@/lib/publish';
import { deleteGroup, listGroups, saveGroup, type MentionGroup } from '@/lib/setup-data';
import { canManageSetup, GROUP_NAME_MAX, parseHandles, type Handles } from '@/lib/setup-rules';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { Skeleton } from '@/components/ux/skeleton';
import { PlatformIcon } from '@/components/marketing/platforms';
import { ConfirmDelete, SearchBox } from '@/components/publish/setup-parts';
import { AtSign, Pencil, Plus, Search, Trash2 } from 'lucide-react';

const NETWORKS = Object.entries(PLATFORM_PUBLISH_CONFIG).map(([value, c]) => ({ value, label: c.label }));
const count = (g: MentionGroup) => Object.values(g.handles).reduce((n, l) => n + l.length, 0);

function GroupDialog({ workspaceId, group, onClose }: { workspaceId: string; group: MentionGroup | null; onClose: (saved: boolean) => void }) {
  const [name, setName] = useState(group?.name ?? '');
  const [text, setText] = useState<Record<string, string>>(
    Object.fromEntries(Object.entries(group?.handles ?? {}).map(([k, v]) => [k, v.join(' ')])));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [nameError, setNameError] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (saving) return;
    if (!name.trim()) { setNameError('Name is required'); nameRef.current?.focus(); return; }
    const handles: Handles = Object.fromEntries(Object.entries(text).map(([k, v]) => [k, parseHandles(v)]));
    setSaving(true);
    const err = await saveGroup(workspaceId, group?.id ?? null, name, handles);
    setSaving(false);
    if (err) setError(err); else onClose(true);
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(false); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{group ? 'Edit mention group' : 'New mention group'}</DialogTitle>
          <DialogDescription>A group of handles to add to a post in one step. Handles differ between networks.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} noValidate className="space-y-4">
          <div>
            <label htmlFor="mg-name" className="mb-1.5 block text-sm font-semibold text-foreground">Name</label>
            <Input id="mg-name" ref={nameRef} value={name} maxLength={GROUP_NAME_MAX} className="h-10" placeholder="Partners"
              aria-invalid={!!nameError} aria-describedby={nameError ? 'mg-name-err' : undefined}
              onChange={(e) => { setName(e.target.value); setError(''); setNameError(''); }} />
            {nameError && <p id="mg-name-err" role="alert" className="mt-1 text-xs text-destructive">{nameError}</p>}
          </div>
          <div className="max-h-[45dvh] space-y-3 overflow-y-auto pr-1">
            {NETWORKS.map((n) => (
              <div key={n.value}>
                <label htmlFor={`mg-${n.value}`} className="mb-1 flex items-center gap-2 text-sm font-medium text-foreground">
                  <PlatformIcon platform={n.value} className="h-4 w-4" />{n.label}
                </label>
                <Textarea id={`mg-${n.value}`} rows={2} value={text[n.value] ?? ''} placeholder="@name @other"
                  onChange={(e) => setText((t) => ({ ...t, [n.value]: e.target.value }))} />
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Separate handles with a space or a comma. Leave a network empty to skip it.</p>
          {error && <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{error}</p>}
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-10 flex-1" onClick={() => onClose(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" className="h-10 flex-1" pending={saving} disabled={saving}>{group ? 'Save' : 'Create'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function MentionGroupsPage() {
  const { workspace, role, isOwner } = useWorkspace();
  const { toast } = useToast();
  const workspaceId = workspace?.id;
  const canManage = canManageSetup(role, isOwner);
  const [groups, setGroups] = useState<MentionGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<MentionGroup | 'new' | null>(null);
  const [deleting, setDeleting] = useState<MentionGroup | null>(null);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    const r = await listGroups(workspaceId);
    setError(r.error);
    if (r.data) setGroups(r.data);
    setLoading(false);
  }, [workspaceId]);
  useEffect(() => { load(); }, [load]);

  const q = search.trim().toLowerCase();
  const shown = groups.filter((g) => !q || g.name.toLowerCase().includes(q) || Object.values(g.handles).some((l) => l.some((h) => h.toLowerCase().includes(q))));

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Mention groups"
        description="Save handles you tag often, for each network, and add them to a post in one step."
        actions={canManage ? <Button onClick={() => setEditing('new')}><Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />New group</Button> : undefined}
      />
      <div className="space-y-4">
        <SearchBox value={search} onChange={setSearch} label="Search groups or handles" />
        {loading ? (
          <div className="space-y-2"><Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" /></div>
        ) : error ? (
          <ErrorState title="Could not load the groups" message={error} onRetry={load} />
        ) : groups.length === 0 ? (
          <EmptyState icon={AtSign} title="No mention groups yet"
            description={canManage ? 'Make a group for the people or brands you tag together.' : 'An admin or manager can add groups.'}
            actionLabel={canManage ? 'New group' : undefined} onAction={canManage ? () => setEditing('new') : undefined} />
        ) : shown.length === 0 ? (
          <EmptyState icon={Search} title="No group matches" description="Try another word." />
        ) : (
          <ul className="space-y-2">
            {shown.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg-card p-3 sm:px-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">{g.name}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {Object.entries(g.handles).map(([n, l]) => (
                      <span key={n} className="inline-flex items-center gap-1"><PlatformIcon platform={n} className="h-3.5 w-3.5" />{l.length}</span>
                    ))}
                    {count(g) === 0 && 'No handles yet'}
                  </p>
                </div>
                {canManage && (
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" className="h-10" onClick={() => setEditing(g)}><Pencil className="mr-1.5 h-4 w-4" aria-hidden="true" />Edit</Button>
                    <Button variant="outline" size="icon" className="h-10 w-10" aria-label={`Delete ${g.name}`} onClick={() => setDeleting(g)}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {editing && workspaceId && (
        <GroupDialog workspaceId={workspaceId} group={editing === 'new' ? null : editing}
          onClose={(saved) => { setEditing(null); if (saved) { toast({ title: 'Group saved', variant: 'success' }); load(); } }} />
      )}
      {deleting && (
        <ConfirmDelete title={`Delete ${deleting.name}?`} description="Posts that already have these handles are not changed."
          run={() => deleteGroup(deleting.id)}
          onClose={(done) => { setDeleting(null); if (done) { toast({ title: 'Group deleted' }); load(); } }} />
      )}
    </PageContainer>
  );
}
