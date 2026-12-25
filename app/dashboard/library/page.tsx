'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Library, LayoutGrid, List, Search, Upload, Plus, FolderInput, Trash2, X } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import {
  PAGE_SIZE, TYPE_LABELS, canEditLibrary, createFolder, deleteItems, updateItem, fetchFolders, fetchLibraryItems, fetchTagNames, moveItems, parseTags,
  saveItemTags, inPostHref, type LibraryFolder, type LibraryItem, type LibraryQuery,
} from '@/lib/library';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { MotionList } from '@/components/ux/motion-list';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import { Spinner } from '@/components/ux/spinner';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { FolderPanel, type FolderSelection } from '@/components/library/folder-panel';
import { ItemCard, ItemRow } from '@/components/library/item-card';

const ALL = 'all';
const NO_FOLDER = 'none';
const NEW_FOLDER = '__new__';

export default function LibraryPage() {
  const { user } = useAuth();
  const { workspace, role, canDo, loading: workspaceLoading } = useWorkspace();
  const { toast } = useToast();
  const router = useRouter();

  const canView = canDo('view_library');
  const canEdit = canEditLibrary(role, canView);

  const [selection, setSelection] = useState<FolderSelection>({ kind: 'all' });
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [type, setType] = useState(ALL);
  const [tag, setTag] = useState(ALL);
  const [creator, setCreator] = useState(ALL);
  const [sortKey, setSortKey] = useState('created-desc');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [page, setPage] = useState(0);

  const [items, setItems] = useState<LibraryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [folders, setFolders] = useState<LibraryFolder[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [unfiled, setUnfiled] = useState(0);
  const [tagNames, setTagNames] = useState<string[]>([]);
  const [creators, setCreators] = useState<{ user_id: string; full_name: string }[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const [tagItem, setTagItem] = useState<LibraryItem | null>(null);
  const [tagText, setTagText] = useState('');
  const [moveTarget, setMoveTarget] = useState<LibraryItem[] | null>(null);
  const [moveTo, setMoveTo] = useState(NO_FOLDER);
  const [newFolderName, setNewFolderName] = useState('');
  const [editItem, setEditItem] = useState<LibraryItem | null>(null);
  const [edit, setEdit] = useState({ name: '', content: '', tags: '' });
  const [deleteTarget, setDeleteTarget] = useState<LibraryItem[] | null>(null);
  const [captionOpen, setCaptionOpen] = useState(false);
  const [caption, setCaption] = useState({ title: '', content: '', tags: '' });
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const query = useMemo<LibraryQuery | null>(() => {
    if (!workspace) return null;
    const [sort, dir] = sortKey.split('-') as ['created' | 'name', 'asc' | 'desc'];
    return {
      workspaceId: workspace.id,
      folderId: selection.kind === 'folder' ? selection.id : null,
      unfiled: selection.kind === 'unfiled',
      search: debounced,
      types: type === ALL ? [] : [type],
      tags: tag === ALL ? [] : [tag],
      creator: creator === ALL ? null : creator,
      sort, dir, page, pageSize: PAGE_SIZE,
    };
  }, [workspace, selection, debounced, type, tag, creator, sortKey, page]);

  const notice = useCallback((message: string, error = false) => {
    toast({ title: message, variant: error ? 'destructive' : undefined });
  }, [toast]);

  const loadSide = useCallback(async () => {
    if (!workspace || !canView) return;
    const [f, names, who] = await Promise.all([
      fetchFolders(workspace.id), fetchTagNames(workspace.id), supabase.rpc('library_creators', { p_workspace_id: workspace.id }),
    ]);
    setFolders(f.folders); setCounts(f.counts); setUnfiled(f.unfiled); setTagNames(names);
    setCreators((who.data ?? []) as { user_id: string; full_name: string }[]);
  }, [workspace, canView]);

  const loadItems = useCallback(async () => {
    if (!query || !canView) return;
    setLoading(true);
    const r = await fetchLibraryItems(query);
    setItems(r.items); setTotal(r.total); setLoadError(r.error); setLoading(false);
  }, [query, canView]);

  useEffect(() => { loadSide(); }, [loadSide]);
  useEffect(() => { loadItems(); }, [loadItems]);
  useEffect(() => { setPage(0); setPicked(new Set()); }, [selection, debounced, type, tag, creator, sortKey]);
  useEffect(() => { setPicked(new Set()); }, [page]);

  const refresh = () => { loadSide(); loadItems(); };
  const folderName = (id: string | null) => {
    const f = folders.find((x) => x.id === id);
    if (!f) return null;
    const parent = folders.find((x) => x.id === f.parent_id);
    return parent ? `${parent.name} / ${f.name}` : f.name;
  };
  const allCount = unfiled + Object.values(counts).reduce((a, b) => a + b, 0);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filtersOn = !!debounced || type !== ALL || tag !== ALL || creator !== ALL;
  const heading = selection.kind === 'all' ? 'All items' : selection.kind === 'unfiled' ? 'Unfiled' : folderName(selection.id) ?? 'Folder';

  const handleUse = async (item: LibraryItem) => {
    if (!user || !workspace) return;
    const r = await inPostHref(item, user.id, workspace.id);
    if (r.error || !r.href) { notice(r.error ?? 'Could not open Compose.', true); return; }
    router.push(r.href);
  };

  const handleCopy = async (item: LibraryItem) => {
    const text = item.source === 'caption' ? item.content : item.file_url ?? '';
    try { await navigator.clipboard.writeText(text); notice(item.source === 'caption' ? 'Text copied' : 'Link copied'); }
    catch { notice('Could not copy. Your browser blocked it.', true); }
  };

  const saveTags = async () => {
    if (!tagItem || !user || !workspace || busy) return;
    setBusy(true);
    const err = await saveItemTags(tagItem, workspace.id, user.id, parseTags(tagText));
    setBusy(false);
    if (err) { setDialogError(err); return; }
    setTagItem(null);
    notice('Tags saved');
    refresh();
  };

  const saveMove = async () => {
    if (!moveTarget || busy) return;
    let target = moveTo === NO_FOLDER ? null : moveTo;
    if (moveTo === NEW_FOLDER) {
      if (!newFolderName.trim()) { setDialogError('Enter a folder name.'); return; }
      if (!user || !workspace) return;
    }
    setBusy(true);
    if (moveTo === NEW_FOLDER && user && workspace) {
      const made = await createFolder(workspace.id, user.id, newFolderName);
      if (made.error || !made.id) { setBusy(false); setDialogError(made.error); return; }
      target = made.id; setNewFolderName(''); setMoveTo(made.id);
    }
    const err = await moveItems(moveTarget, target);
    setBusy(false);
    if (err) { setDialogError(err); notice(err, true); return; }
    setMoveTarget(null); setPicked(new Set());
    notice(moveTarget.length === 1 ? 'Item moved' : `${moveTarget.length} items moved`);
    refresh();
  };

  const saveEdit = async () => {
    if (!editItem || busy) return;
    setBusy(true);
    const err = await updateItem(editItem, { name: edit.name, content: edit.content, tags: parseTags(edit.tags) });
    setBusy(false);
    if (err) { setDialogError(err); return; }
    setEditItem(null);
    notice('Saved');
    refresh();
  };

  const confirmDelete = async () => {
    if (!deleteTarget || !user || busy) return;
    setBusy(true);
    const r = await deleteItems(deleteTarget, user.id);
    setBusy(false);
    setDeleteTarget(null); setPicked(new Set());
    if (r.error) notice(r.done ? `${r.done} deleted. ${r.error}` : r.error, true);
    else notice(r.notice || (r.done === 1 ? 'Item deleted' : `${r.done} items deleted`));
    refresh();
  };

  const saveCaption = async () => {
    if (!user || !workspace || busy) return;
    if (!caption.content.trim()) { setDialogError('Write the text first.'); return; }
    setBusy(true);
    const { data, error } = await supabase.from('ai_content_library').insert({
      user_id: user.id, workspace_id: workspace.id, title: caption.title.trim(), content: caption.content.trim(), platform: 'general',
      content_type: 'post', folder_id: selection.kind === 'folder' ? selection.id : null,
    }).select('id').single();
    const tags = parseTags(caption.tags);
    let tagErr = '';
    if (!error && data && tags.length) {
      tagErr = await saveItemTags({ id: (data as { id: string }).id, source: 'caption' } as LibraryItem, workspace.id, user.id, tags);
    }
    setBusy(false);
    if (error) { setDialogError(error.message); return; }
    setCaptionOpen(false); setCaption({ title: '', content: '', tags: '' });
    if (tagErr) notice(`Saved, but the tags were not added: ${tagErr}`, true); else notice('Saved to the library');
    refresh();
  };

  const folderOptions = folders
    .filter((f) => !f.parent_id).flatMap((f) => [f, ...folders.filter((c) => c.parent_id === f.id)]);
  const pickedItems = items.filter((i) => picked.has(`${i.source}:${i.id}`));
  const toggle = (item: LibraryItem, on: boolean) => setPicked((prev) => {
    const next = new Set(prev); const k = `${item.source}:${item.id}`;
    if (on) next.add(k); else next.delete(k);
    return next;
  });
  const handlers = (item: LibraryItem) => ({
    canEdit, selected: picked.has(`${item.source}:${item.id}`), folderName: selection.kind === 'folder' ? null : folderName(item.folder_id),
    onSelect: (c: boolean) => toggle(item, c), onUse: handleUse, onCopy: handleCopy,
    onTags: (i: LibraryItem) => { setTagItem(i); setTagText(i.tags.join(', ')); setDialogError(''); },
    onEdit: (i: LibraryItem) => { setEditItem(i); setEdit({ name: i.name, content: i.content, tags: i.tags.join(', ') }); setDialogError(''); },
    onDelete: (i: LibraryItem) => setDeleteTarget([i]),
    onMove: (i: LibraryItem) => { setMoveTarget([i]); setMoveTo(i.folder_id ?? NO_FOLDER); setDialogError(''); },
  });

  if (!workspaceLoading && workspace && !canView) {
    return (
      <PageContainer>
        <PageHeader title="Library" description="Saved captions and media, in folders" />
        <EmptyState icon={Library} title="You do not have access to the library" description="Ask a workspace admin to turn on the library for your role." />
      </PageContainer>
    );
  }

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Library"
        description="Saved captions and media, in folders"
        actions={canEdit ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => { setCaptionOpen(true); setDialogError(''); }}><Plus className="mr-1.5 h-4 w-4" />Save a caption</Button>
            <Button asChild><Link href="/dashboard/media"><Upload className="mr-1.5 h-4 w-4" />Add media</Link></Button>
          </div>
        ) : undefined}
      />
      {!canEdit && canView && <p className="mb-4 text-sm text-muted-foreground">You can view the library and use items in posts. Only admins, managers and content schedulers can change it.</p>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
        {workspace && user && (
          <FolderPanel
            workspaceId={workspace.id} userId={user.id} folders={folders} counts={counts} total={allCount} unfiled={unfiled}
            selection={selection} canEdit={canEdit} onSelect={setSelection} onChanged={refresh} onNotice={notice}
          />
        )}

        <div className="min-w-0">
          <div className="mb-4 flex flex-col gap-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative min-w-0 flex-1 sm:max-w-sm">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input placeholder="Search name, text or tag" aria-label="Search library" value={search} onChange={(e) => setSearch(e.target.value)} className="h-10 pl-9" />
              </div>
              <Segmented label="View mode" className="shrink-0">
                <button onClick={() => setViewMode('grid')} aria-label="Grid view" aria-pressed={viewMode === 'grid'} className={segmentItem(viewMode === 'grid', 'w-9 px-0 sm:px-0')}><LayoutGrid className="h-4 w-4" /></button>
                <button onClick={() => setViewMode('list')} aria-label="List view" aria-pressed={viewMode === 'list'} className={segmentItem(viewMode === 'list', 'w-9 px-0 sm:px-0')}><List className="h-4 w-4" /></button>
              </Segmented>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              <Select value={type} onValueChange={setType}>
                <SelectTrigger className="h-10 sm:w-40" aria-label="Filter by type"><SelectValue placeholder="All types" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All types</SelectItem>
                  {Object.entries(TYPE_LABELS).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={tag} onValueChange={setTag}>
                <SelectTrigger className="h-10 sm:w-40" aria-label="Filter by tag"><SelectValue placeholder="All tags" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All tags</SelectItem>
                  {tagNames.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={creator} onValueChange={setCreator}>
                <SelectTrigger className="h-10 sm:w-44" aria-label="Filter by creator"><SelectValue placeholder="All creators" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All creators</SelectItem>
                  {creators.map((c) => <SelectItem key={c.user_id} value={c.user_id}>{c.full_name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={sortKey} onValueChange={setSortKey}>
                <SelectTrigger className="h-10 sm:w-44" aria-label="Sort by"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="created-desc">Newest first</SelectItem>
                  <SelectItem value="created-asc">Oldest first</SelectItem>
                  <SelectItem value="name-asc">Name A to Z</SelectItem>
                  <SelectItem value="name-desc">Name Z to A</SelectItem>
                </SelectContent>
              </Select>
              {filtersOn && (
                <Button variant="ghost" onClick={() => { setSearch(''); setType(ALL); setTag(ALL); setCreator(ALL); }}><X className="mr-1.5 h-4 w-4" />Clear filters</Button>
              )}
            </div>
          </div>

          <div className="mb-3 flex min-h-9 flex-wrap items-center gap-3">
            <h2 className="text-lg font-semibold text-foreground">{heading}</h2>
            <span className="text-sm text-muted-foreground">{total} item{total === 1 ? '' : 's'}</span>
            {canEdit && picked.size > 0 && (
              <Button size="sm" variant="outline" onClick={() => { setMoveTarget(pickedItems); setMoveTo(NO_FOLDER); setDialogError(''); }}>
                <FolderInput className="mr-1.5 h-4 w-4" />Move {picked.size} selected
              </Button>
            )}
            {canEdit && picked.size > 0 && (
              <Button size="sm" variant="outline" onClick={() => setDeleteTarget(pickedItems)} className="text-destructive">
                <Trash2 className="mr-1.5 h-4 w-4" />Delete {picked.size} selected
              </Button>
            )}
          </div>

          {loading ? (
            <div className="flex justify-center py-20"><Spinner label="Loading library" className="h-6 w-6" /></div>
          ) : loadError ? (
            <ErrorState title="Could not load the library" message={loadError} />
          ) : items.length === 0 ? (
            <EmptyState
              icon={Library}
              title={filtersOn ? 'No results found' : selection.kind === 'all' ? 'Your library is empty' : 'This folder is empty'}
              description={filtersOn ? 'Try other words or clear the filters.' : canEdit ? 'Save a caption or add media, then file it in a folder.' : 'Nothing has been added yet.'}
            />
          ) : (
            <>
              <MotionList className={viewMode === 'grid' ? 'grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3' : 'space-y-2'}>
                {items.map((item) => viewMode === 'grid'
                  ? <ItemCard key={`${item.source}:${item.id}`} item={item} h={handlers(item)} />
                  : <ItemRow key={`${item.source}:${item.id}`} item={item} h={handlers(item)} />)}
              </MotionList>
              {pages > 1 && (
                <div className="mt-6 flex items-center justify-between gap-3">
                  <Button variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
                  <span className="text-sm text-muted-foreground">Page {page + 1} of {pages}</span>
                  <Button variant="outline" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <Dialog open={!!tagItem} onOpenChange={(o) => { if (!o) setTagItem(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit tags</DialogTitle>
            <DialogDescription>Separate tags with commas or semicolons. Up to 10 tags.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="lib-tags">Tags</Label>
            <Input id="lib-tags" value={tagText} onChange={(e) => setTagText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') saveTags(); }} autoFocus />
            {tagNames.length > 0 && (
              <div className="flex flex-wrap gap-1" aria-label="Existing tags">
                {tagNames.slice(0, 30).map((t) => (
                  <button key={t} type="button" onClick={() => setTagText((cur) => parseTags(`${cur},${t}`).join(', '))} className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Badge variant="neutral">{t}</Badge>
                  </button>
                ))}
              </div>
            )}
            {dialogError && <p role="alert" className="text-sm text-destructive">{dialogError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTagItem(null)}>Cancel</Button>
            <Button onClick={saveTags} disabled={busy}>{busy ? 'Saving…' : 'Save tags'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editItem} onOpenChange={(o) => { if (!o && !busy) setEditItem(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit {editItem?.source === 'caption' ? 'caption' : 'item'}</DialogTitle>
            <DialogDescription>Separate tags with commas or semicolons. Up to 10 tags.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="edit-title">{editItem?.source === 'caption' ? 'Title (optional)' : 'Name'}</Label>
              <Input id="edit-title" value={edit.name} maxLength={80} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </div>
            {editItem?.source === 'caption' && (
              <div className="space-y-1.5">
                <Label htmlFor="edit-text">Text</Label>
                <Textarea id="edit-text" rows={6} value={edit.content} onChange={(e) => setEdit({ ...edit, content: e.target.value })} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="edit-tags">Tags</Label>
              <Input id="edit-tags" value={edit.tags} onChange={(e) => setEdit({ ...edit, tags: e.target.value })} />
            </div>
            {dialogError && <p role="alert" className="text-sm text-destructive">{dialogError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditItem(null)} disabled={busy}>Cancel</Button>
            <Button onClick={saveEdit} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteTarget} onOpenChange={(o) => { if (!o && !busy) setDeleteTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {deleteTarget?.length === 1 ? 'this item' : `${deleteTarget?.length ?? 0} items`}?</DialogTitle>
            <DialogDescription>
              {deleteTarget?.length === 1 ? `“${deleteTarget[0].name}” will be deleted.` : 'The selected items will be deleted.'}
              {deleteTarget?.some((i) => i.source === 'media') ? ' Uploaded files are removed from storage too. Posts that use them may lose the file.' : ''} This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={busy}>Cancel</Button>
            <Button variant="destructive" onClick={confirmDelete} disabled={busy}>{busy ? 'Deleting…' : 'Delete'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!moveTarget} onOpenChange={(o) => { if (!o) setMoveTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move to folder</DialogTitle>
            <DialogDescription>{moveTarget?.length === 1 ? moveTarget[0].name : `${moveTarget?.length ?? 0} items`}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="move-to">Folder</Label>
            <Select value={moveTo} onValueChange={setMoveTo}>
              <SelectTrigger id="move-to" className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_FOLDER}>Unfiled</SelectItem>
                {folderOptions.map((f) => <SelectItem key={f.id} value={f.id}>{folderName(f.id)}</SelectItem>)}
                <SelectItem value={NEW_FOLDER}>New folder…</SelectItem>
              </SelectContent>
            </Select>
            {moveTo === NEW_FOLDER && (
              <Input aria-label="New folder name" placeholder="Folder name" value={newFolderName} maxLength={60} autoFocus
                onChange={(e) => setNewFolderName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') saveMove(); }} />
            )}
            {dialogError && <p role="alert" className="text-sm text-destructive">{dialogError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoveTarget(null)}>Cancel</Button>
            <Button onClick={saveMove} disabled={busy}>{busy ? 'Moving…' : 'Move'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={captionOpen} onOpenChange={setCaptionOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save a caption</DialogTitle>
            <DialogDescription>{selection.kind === 'folder' ? `It will go in “${heading}”.` : 'It will be saved as Unfiled.'}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="cap-title">Title (optional)</Label>
              <Input id="cap-title" value={caption.title} maxLength={80} onChange={(e) => setCaption({ ...caption, title: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cap-text">Text</Label>
              <Textarea id="cap-text" rows={6} value={caption.content} onChange={(e) => setCaption({ ...caption, content: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cap-tags">Tags (optional)</Label>
              <Input id="cap-tags" value={caption.tags} onChange={(e) => setCaption({ ...caption, tags: e.target.value })} />
              <p className="text-xs text-muted-foreground">Separate tags with commas or semicolons. Up to 10 tags.</p>
            </div>
            {dialogError && <p role="alert" className="text-sm text-destructive">{dialogError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCaptionOpen(false)}>Cancel</Button>
            <Button onClick={saveCaption} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
