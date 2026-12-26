'use client';

import { useState } from 'react';
import { Folder, FolderPlus, FolderOpen, Pencil, Trash2, Library } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { deleteMedia } from '@/lib/media-upload';
import type { LibraryFolder } from '@/lib/library';
import { cn } from '@/lib/utils';

export type FolderSelection = { kind: 'all' } | { kind: 'unfiled' } | { kind: 'folder'; id: string };

interface Props {
  workspaceId: string;
  userId: string;
  folders: LibraryFolder[];
  counts: Record<string, number>;
  total: number;
  unfiled: number;
  selection: FolderSelection;
  canEdit: boolean;
  onSelect: (s: FolderSelection) => void;
  onChanged: () => void;
  onNotice: (message: string, error?: boolean) => void;
}

export function FolderPanel({ workspaceId, userId, folders, counts, total, unfiled, selection, canEdit, onSelect, onChanged, onNotice }: Props) {
  const [nameDialog, setNameDialog] = useState<{ mode: 'create' | 'rename'; parentId: string | null; folder?: LibraryFolder } | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState('');
  const [toDelete, setToDelete] = useState<LibraryFolder | null>(null);
  const [deleteItems, setDeleteItems] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const topLevel = folders.filter((f) => !f.parent_id);
  const childrenOf = (id: string) => folders.filter((f) => f.parent_id === id);
  const folderTotal = (f: LibraryFolder) => (counts[f.id] ?? 0) + childrenOf(f.id).reduce((n, c) => n + (counts[c.id] ?? 0), 0);

  const openDialog = (d: NonNullable<typeof nameDialog>) => {
    setNameDialog(d); setName(d.folder?.name ?? ''); setDialogError('');
  };

  const save = async () => {
    if (!nameDialog || saving) return;
    const clean = name.trim();
    if (!clean) { setDialogError('Enter a folder name.'); return; }
    setSaving(true);
    const { error } = nameDialog.mode === 'create'
      ? await supabase.from('library_folders').insert({ workspace_id: workspaceId, parent_id: nameDialog.parentId, name: clean, created_by: userId })
      : await supabase.from('library_folders').update({ name: clean }).eq('id', nameDialog.folder!.id);
    setSaving(false);
    if (error) {
      setDialogError(error.code === '23505' ? 'A folder with this name already exists here.' : error.message);
      return;
    }
    setNameDialog(null);
    onNotice(nameDialog.mode === 'create' ? 'Folder created' : 'Folder renamed');
    onChanged();
  };

  const confirmDelete = async () => {
    if (!toDelete || deleting) return;
    setDeleting(true);
    try {
      if (deleteItems) {
        // Media files are removed one by one so the stored files go too; captions go with the folder.
        const ids = [toDelete.id, ...childrenOf(toDelete.id).map((c) => c.id)];
        for (;;) {
          const { data, error } = await supabase.from('media_library').select('id, file_url, uploaded_by').in('folder_id', ids).limit(100);
          if (error) throw new Error(error.message);
          if (!data?.length) break;
          for (const m of data) await deleteMedia(m, userId);
        }
      }
      const { error } = await supabase.rpc('delete_library_folder', { p_folder_id: toDelete.id, p_delete_items: deleteItems });
      if (error) throw new Error(error.message);
      if (selection.kind === 'folder' && (selection.id === toDelete.id || childrenOf(toDelete.id).some((c) => c.id === selection.id))) onSelect({ kind: 'all' });
      onNotice(deleteItems ? 'Folder and its items deleted' : 'Folder deleted. Its items moved to Unfiled.');
      onChanged();
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Could not delete the folder.', true);
      onChanged();
    }
    setDeleting(false);
    setToDelete(null);
    setDeleteItems(false);
  };

  const row = (active: boolean, depth = 0) => cn(
    'flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    depth > 0 && 'pl-8',
    active ? 'bg-accent font-semibold text-primary' : 'text-foreground hover:bg-muted',
  );

  const renderFolder = (f: LibraryFolder, depth: number) => {
    const active = selection.kind === 'folder' && selection.id === f.id;
    return (
      <li key={f.id}>
        <div className="group flex items-center">
          <button type="button" onClick={() => onSelect({ kind: 'folder', id: f.id })} aria-current={active ? 'true' : undefined} className={cn(row(active, depth), 'min-w-0 flex-1')}>
            {active ? <FolderOpen className="h-4 w-4 shrink-0" aria-hidden="true" /> : <Folder className="h-4 w-4 shrink-0" aria-hidden="true" />}
            <span className="min-w-0 flex-1 truncate">{f.name}</span>
            <span className="text-xs text-muted-foreground">{depth === 0 ? folderTotal(f) : counts[f.id] ?? 0}</span>
          </button>
          {canEdit && (
            <div className="flex shrink-0">
              {depth === 0 && (
                <Button variant="ghost" size="icon" className="h-10 w-10 lg:h-9 lg:w-9" aria-label={`Add a sub-folder to ${f.name}`} onClick={() => openDialog({ mode: 'create', parentId: f.id })}>
                  <FolderPlus className="h-4 w-4" />
                </Button>
              )}
              <Button variant="ghost" size="icon" className="h-10 w-10 lg:h-9 lg:w-9" aria-label={`Rename ${f.name}`} onClick={() => openDialog({ mode: 'rename', parentId: f.parent_id, folder: f })}>
                <Pencil className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" className="h-10 w-10 text-destructive lg:h-9 lg:w-9" aria-label={`Delete ${f.name}`} onClick={() => { setToDelete(f); setDeleteItems(false); }}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
        {depth === 0 && childrenOf(f.id).length > 0 && <ul className="space-y-0.5">{childrenOf(f.id).map((c) => renderFolder(c, 1))}</ul>}
      </li>
    );
  };

  const subCount = toDelete ? childrenOf(toDelete.id).length : 0;

  return (
    <nav aria-label="Library folders" className="rounded-xl border border-border/70 bg-card p-3 shadow-card">
      <div className="mb-2 flex items-center justify-between px-1">
        <h2 className="text-sm font-semibold text-foreground">Folders</h2>
        {canEdit && (
          <Button variant="ghost" size="sm" onClick={() => openDialog({ mode: 'create', parentId: null })}>
            <FolderPlus className="mr-1.5 h-4 w-4" />New folder
          </Button>
        )}
      </div>
      <ul className="space-y-0.5">
        <li>
          <button type="button" onClick={() => onSelect({ kind: 'all' })} aria-current={selection.kind === 'all' ? 'true' : undefined} className={row(selection.kind === 'all')}>
            <Library className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="flex-1">All items</span><span className="text-xs text-muted-foreground">{total}</span>
          </button>
        </li>
        <li>
          <button type="button" onClick={() => onSelect({ kind: 'unfiled' })} aria-current={selection.kind === 'unfiled' ? 'true' : undefined} className={row(selection.kind === 'unfiled')}>
            <Folder className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="flex-1">Unfiled</span><span className="text-xs text-muted-foreground">{unfiled}</span>
          </button>
        </li>
        {topLevel.map((f) => renderFolder(f, 0))}
      </ul>
      {topLevel.length === 0 && <p className="px-3 pt-2 text-xs text-muted-foreground">No folders yet.</p>}

      <Dialog open={!!nameDialog} onOpenChange={(o) => { if (!o) setNameDialog(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{nameDialog?.mode === 'rename' ? 'Rename folder' : nameDialog?.parentId ? 'New sub-folder' : 'New folder'}</DialogTitle>
            <DialogDescription>Folders hold saved captions and media. Sub-folders go one level deep.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="folder-name">Name</Label>
            <Input id="folder-name" value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
            {dialogError && <p role="alert" className="text-sm text-destructive">{dialogError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNameDialog(null)}>Cancel</Button>
            <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : nameDialog?.mode === 'rename' ? 'Rename' : 'Create'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => { if (!o && !deleting) setToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{toDelete?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {subCount > 0 ? `Its ${subCount} sub-folder${subCount === 1 ? '' : 's'} will be deleted too. ` : ''}
              {deleteItems ? 'All items inside will be deleted for good, and uploaded files will be removed from storage.' : 'The items inside are kept and move to Unfiled.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex items-center gap-2">
            <Checkbox id="delete-items" checked={deleteItems} onCheckedChange={(v) => setDeleteItems(v === true)} />
            <Label htmlFor="delete-items" className="text-sm font-normal">Also delete the items inside</Label>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); confirmDelete(); }} disabled={deleting} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {deleting ? 'Deleting…' : 'Delete folder'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </nav>
  );
}
