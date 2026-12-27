'use client';

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { ACCEPTED_MEDIA } from '@/lib/media-checks';
import { deleteMedia, uploadMedia } from '@/lib/media-upload';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { StatCard } from '@/components/ux/stat-card';
import { StatGrid } from '@/components/ux/stat-grid';
import { MotionList } from '@/components/ux/motion-list';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import { ImageEditorDialog, type EditorSource } from '@/components/media/image-editor-dialog';
import { WatermarkDialog } from '@/components/media/watermark-dialog';
import { watermarkFiles, watermarkReady, type WatermarkSettings } from '@/lib/image-canvas';
import { getWatermark } from '@/lib/watermark';
import { Switch } from '@/components/ui/switch';
import { Spinner } from '@/components/ux/spinner';
import { EmptyState } from '@/components/ux/states';
import {
  Image, Upload, Search, RefreshCw, Grid, List, Film, FileText, Music, File, Link as LinkIcon,
  Trash2, X, AlertCircle, Pencil, Stamp,
} from 'lucide-react';

type FileType = 'image' | 'video' | 'document' | 'audio' | 'other';

interface MediaItem {
  id: string;
  name: string;
  file_url: string;
  file_type: FileType | null;
  mime_type: string | null;
  file_size_bytes: number | null;
  tags: string[];
  alt_text: string | null;
  is_ai_generated: boolean;
  uploaded_by: string | null;
  created_at: string;
  client?: { company_name: string } | null;
}

const TYPE_ICONS: Record<FileType, any> = {
  image: Image, video: Film, document: FileText, audio: Music, other: File,
};

const TYPE_COLORS: Record<FileType, { bg: string; text: string }> = {
  image:    { bg: 'bg-info-soft',        text: 'text-info' },
  video:    { bg: 'bg-accent',           text: 'text-accent-foreground' },
  document: { bg: 'bg-warning-soft',     text: 'text-warning' },
  audio:    { bg: 'bg-success-soft',     text: 'text-success' },
  other:    { bg: 'bg-muted',            text: 'text-muted-foreground' },
};

function formatBytes(bytes: number | null): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function MediaPage() {
  const { user } = useAuth();
  const { workspace, canDo, role } = useWorkspace();
  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', file_url: '', file_type: 'image' as FileType, alt_text: '', tags: '' });

  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [addError, setAddError] = useState('');
  const [toDelete, setToDelete] = useState<MediaItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<EditorSource | null>(null);
  const [mark, setMark] = useState<WatermarkSettings | null>(null);
  const [markOpen, setMarkOpen] = useState(false);
  const [applyMark, setApplyMark] = useState(false);
  const canEditMark = role === 'admin' || role === 'master_admin';

  const canUpload = canDo('upload_media');

  const loadItems = async () => {
    if (!workspace) return;
    const { data, error } = await supabase
      .from('media_library')
      .select('*, client:clients(company_name)')
      .eq('workspace_id', workspace.id)
      .order('created_at', { ascending: false });
    if (error) setErrors((prev) => [...prev, `Could not load the library: ${error.message}`]);
    else setItems(data ?? []);
    setLoading(false);
  };

  useEffect(() => { loadItems(); }, [workspace]);

  useEffect(() => {
    if (!workspace || !canUpload) { setMark(null); return; }
    let alive = true;
    getWatermark(workspace.id).then((s) => { if (alive) { setMark(s); setApplyMark(!!s?.apply_by_default && watermarkReady(s)); } }).catch(() => { if (alive) setMark(null); });
    return () => { alive = false; };
  }, [workspace, canUpload]);

  // Saves an edited picture as a new library item. The original stays.
  const saveEdited = async (file: File) => {
    if (!user || !workspace) throw new Error('Your workspace is still loading. Try again in a moment.');
    const result = await uploadMedia([file], user.id, workspace.id);
    if (result.errors.length > 0) throw new Error(result.errors[0]);
    setNotice(`Saved as a new image: ${result.uploaded[0]?.name ?? file.name}.`);
    loadItems();
  };

  const handleAdd = async () => {
    if (!user || !workspace || !form.name.trim() || !form.file_url.trim()) return;
    setSaving(true);
    setAddError('');
    const { error } = await supabase.from('media_library').insert({
      workspace_id: workspace.id,
      name: form.name,
      file_url: form.file_url,
      file_type: form.file_type,
      alt_text: form.alt_text || null,
      tags: form.tags ? form.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
      uploaded_by: user.id,
    });
    setSaving(false);
    if (error) { setAddError(`Could not add the asset: ${error.message}`); return; }
    setAddOpen(false);
    setForm({ name: '', file_url: '', file_type: 'image', alt_text: '', tags: '' });
    loadItems();
  };

  const handleFiles = async (files: File[]) => {
    if (files.length === 0 || uploading) return;
    setNotice('');
    if (!canUpload) { setErrors(['Your role cannot upload media to this workspace.']); return; }
    if (!user || !workspace) { setErrors(['Your workspace is still loading. Try again in a moment.']); return; }
    setErrors([]);
    setUploadPercent(0);
    setUploading(true);
    let toUpload = files;
    const markErrors: string[] = [];
    if (applyMark && watermarkReady(mark)) {
      const marked = await watermarkFiles(files, mark!);
      toUpload = marked.files;
      markErrors.push(...marked.errors);
    }
    const result = toUpload.length > 0 ? await uploadMedia(toUpload, user.id, workspace.id, setUploadPercent) : { uploaded: [], errors: [] as string[] };
    setUploading(false);
    setErrors([...markErrors, ...result.errors]);
    if (result.uploaded.length > 0) {
      setNotice(`${result.uploaded.length} file${result.uploaded.length !== 1 ? 's' : ''} uploaded.`);
      loadItems();
    }
  };

  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');

  const handleDrop = (e: React.DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setDragging(false);
    handleFiles(Array.from(e.dataTransfer.files));
  };

  const handleDelete = async () => {
    if (!user || !toDelete) return;
    setDeleting(true);
    setErrors([]);
    setNotice('');
    try {
      const info = await deleteMedia(toDelete, user.id);
      setNotice(info ?? `"${toDelete.name}" deleted.`);
    } catch (err: any) {
      setErrors([err?.message ?? 'Could not delete this item.']);
    }
    setDeleting(false);
    setToDelete(null);
    loadItems();
  };

  const filtered = items.filter((item) => {
    const matchSearch = item.name.toLowerCase().includes(search.toLowerCase()) ||
      item.tags.some((t) => t.toLowerCase().includes(search.toLowerCase()));
    const matchType = filterType === 'all' || item.file_type === filterType;
    return matchSearch && matchType;
  });

  const typeCounts = {
    image: items.filter((i) => i.file_type === 'image').length,
    video: items.filter((i) => i.file_type === 'video').length,
    document: items.filter((i) => i.file_type === 'document').length,
    ai: items.filter((i) => i.is_ai_generated).length,
  };

  return (
    <div
      className={`rounded-xl ${dragging ? 'bg-accent/60 ring-2 ring-inset ring-ring' : ''}`}
      onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={handleDrop}
    >
    <PageContainer className="animate-fade-up">
      <input
        ref={fileInputRef} type="file" multiple accept={ACCEPTED_MEDIA} className="hidden" aria-label="Upload media files"
        onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; handleFiles(files); }}
      />
      <PageHeader
        title="Media library"
        description={
          <>
            {items.length} {items.length === 1 ? 'asset' : 'assets'} in your workspace.
            {canUpload && (
              <span className="block">
                Drag files anywhere onto this page, or use Upload. JPEG, PNG, WebP, GIF, MP4 or MOV, up to 1 GB each. Anyone with a file&apos;s link can open it.
              </span>
            )}
          </>
        }
        actions={
          canUpload ? (
            <>
              <Button variant="outline" onClick={() => setMarkOpen(true)}>
                <Stamp className="mr-1.5 h-4 w-4" aria-hidden="true" /> Watermark
              </Button>
              {watermarkReady(mark) && (
                <label className="flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium text-foreground">
                  <Switch checked={applyMark} onCheckedChange={setApplyMark} aria-label="Apply watermark to new uploads" />
                  Apply watermark
                </label>
              )}
              <Button variant="outline" onClick={() => { setAddError(''); setAddOpen(true); }}>
                <LinkIcon className="mr-1.5 h-4 w-4" /> Add by URL
              </Button>
              <Button onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                {uploading ? <RefreshCw className="mr-1.5 h-4 w-4 animate-spin" /> : <Upload className="mr-1.5 h-4 w-4" />}
                {uploading ? `Uploading… ${uploadPercent}%` : 'Upload'}
              </Button>
            </>
          ) : undefined
        }
      />

      {uploading && (
        <div className="mb-6 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={uploadPercent}>
          <div className="h-full rounded-full bg-primary transition-[width] duration-200" style={{ width: `${uploadPercent}%` }} />
        </div>
      )}
      {errors.length > 0 && (
        <div role="alert" className="mb-6 flex items-start gap-2 rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
          <ul className="min-w-0 flex-1 space-y-1 break-words">{errors.map((msg, i) => <li key={i}>{msg}</li>)}</ul>
          <button onClick={() => setErrors([])} aria-label="Dismiss errors" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md hover:bg-background/60"><X className="h-4 w-4" /></button>
        </div>
      )}
      {notice && (
        <div role="status" className="mb-6 flex items-start gap-2 rounded-lg bg-success-soft p-3 text-sm text-success">
          <span className="min-w-0 flex-1 break-words">{notice}</span>
          <button onClick={() => setNotice('')} aria-label="Dismiss message" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md hover:bg-background/60"><X className="h-4 w-4" /></button>
        </div>
      )}

      <StatGrid columns={4} className="mb-6">
        <StatCard label="Images" value={typeCounts.image} tone="info" />
        <StatCard label="Videos" value={typeCounts.video} tone="primary" />
        <StatCard label="Documents" value={typeCounts.document} tone="warning" />
        <StatCard label="AI Generated" value={typeCounts.ai} tone="success" />
      </StatGrid>

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[180px] flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input placeholder="Search media..." aria-label="Search media" value={search} onChange={(e) => setSearch(e.target.value)} className="h-10 pl-9 text-sm" />
        </div>
        <Select value={filterType} onValueChange={setFilterType}>
          <SelectTrigger className="h-10 w-36 text-sm" aria-label="Filter by type"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            <SelectItem value="image">Images</SelectItem>
            <SelectItem value="video">Video</SelectItem>
            <SelectItem value="document">Documents</SelectItem>
            <SelectItem value="audio">Audio</SelectItem>
          </SelectContent>
        </Select>
        <Segmented label="View mode" className="shrink-0">
          <button onClick={() => setViewMode('grid')} aria-label="Grid view" aria-pressed={viewMode === 'grid'} className={segmentItem(viewMode === 'grid', 'w-9 px-0 sm:px-0')}>
            <Grid className="h-4 w-4" />
          </button>
          <button onClick={() => setViewMode('list')} aria-label="List view" aria-pressed={viewMode === 'list'} className={segmentItem(viewMode === 'list', 'w-9 px-0 sm:px-0')}>
            <List className="h-4 w-4" />
          </button>
        </Segmented>
        <Button variant="outline" onClick={loadItems} aria-label="Refresh media" className="h-10 w-10 px-0">
          <RefreshCw className="h-4 w-4" />
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Spinner label="Loading media" className="h-6 w-6" /></div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Image}
          title={search ? 'No media found' : 'No media yet'}
          description="Upload images and videos to your workspace library."
          actionLabel={canUpload && !search ? 'Upload First Asset' : undefined}
          onAction={canUpload && !search ? () => fileInputRef.current?.click() : undefined}
        />
      ) : viewMode === 'grid' ? (
        <MotionList className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {filtered.map((item) => {
            const ft = item.file_type ?? 'other';
            const TypeIcon = TYPE_ICONS[ft] ?? File;
            const tc = TYPE_COLORS[ft];
            return (
              <div key={item.id} className="group relative overflow-hidden rounded-xl border border-border/70 bg-card shadow-card transition-shadow hover:shadow-card-hover">
                {ft === 'image' ? (
                  <div className="relative aspect-square overflow-hidden bg-muted">
                    <img src={item.file_url} alt={item.alt_text ?? item.name} className="h-full w-full object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                  </div>
                ) : (
                  <div className={`flex aspect-square items-center justify-center ${tc.bg}`}>
                    <TypeIcon className={`h-10 w-10 ${tc.text}`} aria-hidden="true" />
                  </div>
                )}
                {canUpload && ft === 'image' && (
                  <button onClick={() => setEditing({ name: item.name, url: item.file_url })} aria-label={`Edit image ${item.name}`}
                    className="absolute left-2 top-2 flex h-10 w-10 items-center justify-center rounded-lg bg-card text-foreground shadow-float transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Pencil className="h-4 w-4" />
                  </button>
                )}
                {canUpload && (
                  <button onClick={() => setToDelete(item)} aria-label={`Delete ${item.name}`}
                    className="absolute right-2 top-2 flex h-10 w-10 items-center justify-center rounded-lg bg-destructive text-destructive-foreground shadow-float transition-colors hover:bg-destructive-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
                <div className="p-3">
                  <p className="truncate text-sm font-medium text-foreground">{item.name}</p>
                  <p className="text-xs text-muted-foreground">{formatBytes(item.file_size_bytes)}</p>
                </div>
              </div>
            );
          })}
        </MotionList>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-card">
          <div className="divide-y divide-border/70">
            {filtered.map((item) => {
              const ft = item.file_type ?? 'other';
              const TypeIcon = TYPE_ICONS[ft] ?? File;
              const tc = TYPE_COLORS[ft];
              return (
                <div key={item.id} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/60 sm:gap-4 sm:px-5">
                  <div className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg ${tc.bg}`}>
                    <TypeIcon className={`h-5 w-5 ${tc.text}`} aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{item.name}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2">
                      {item.tags.slice(0, 3).map((tag) => (
                        <span key={tag} className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{tag}</span>
                      ))}
                    </div>
                  </div>
                  <span className="hidden text-xs text-muted-foreground min-[420px]:block">{formatBytes(item.file_size_bytes)}</span>
                  <span className="hidden text-xs text-muted-foreground sm:block">
                    {new Date(item.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                  </span>
                  {canUpload && ft === 'image' && (
                    <button onClick={() => setEditing({ name: item.name, url: item.file_url })} aria-label={`Edit image ${item.name}`} className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <Pencil className="h-4 w-4" />
                    </button>
                  )}
                  {canUpload && (
                    <button onClick={() => setToDelete(item)} aria-label={`Delete ${item.name}`} className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive-soft hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Add Asset Dialog */}
      <ImageEditorDialog open={!!editing} onOpenChange={(o) => { if (!o) setEditing(null); }} source={editing} onSave={saveEdited} />
      {workspace && (
        <WatermarkDialog
          open={markOpen} onOpenChange={setMarkOpen} workspaceId={workspace.id} settings={mark} canEdit={canEditMark}
          images={items.filter((i) => i.file_type === 'image').map((i) => ({ id: i.id, name: i.name, file_url: i.file_url }))}
          onSaved={(s) => { setMark(s); setApplyMark(s.apply_by_default); }}
        />
      )}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Add media by URL</DialogTitle></DialogHeader>
          <div className="mt-2 space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-foreground">Asset Name *</label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Summer banner 2026" className="h-10" />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-foreground">File URL *</label>
              <Input value={form.file_url} onChange={(e) => setForm({ ...form, file_url: e.target.value })} placeholder="https://example.com/image.jpg" className="h-10" />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-foreground">Type</label>
                <Select value={form.file_type} onValueChange={(v) => setForm({ ...form, file_type: v as FileType })}>
                  <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="image">Image</SelectItem>
                    <SelectItem value="video">Video</SelectItem>
                    <SelectItem value="document">Document</SelectItem>
                    <SelectItem value="audio">Audio</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-foreground">Alt text</label>
                <Input value={form.alt_text} onChange={(e) => setForm({ ...form, alt_text: e.target.value })} placeholder="Descriptive text" className="h-10" />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-foreground">Tags <span className="font-normal text-muted-foreground">(comma-separated)</span></label>
              <Input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="summer, banner, campaign" className="h-10" />
            </div>
            {addError && <p role="alert" className="text-sm text-destructive">{addError}</p>}
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="h-10 flex-1" onClick={() => setAddOpen(false)}>Cancel</Button>
              <Button className="h-10 flex-1" onClick={handleAdd} pending={saving} disabled={!form.name.trim() || !form.file_url.trim()}>
                Add Asset
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <Dialog open={!!toDelete} onOpenChange={(open) => { if (!open && !deleting) setToDelete(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Delete this media?</DialogTitle></DialogHeader>
          <p className="break-words text-sm text-muted-foreground">
            &quot;{toDelete?.name}&quot; will be deleted. Drafts and scheduled posts that use it will no longer have the file and may fail to publish.
          </p>
          <div className="flex gap-2 pt-1">
            <Button variant="outline" className="h-10 flex-1" onClick={() => setToDelete(null)} disabled={deleting}>Cancel</Button>
            <Button variant="destructive" className="h-10 flex-1" onClick={handleDelete} pending={deleting}>Delete</Button>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
    </div>
  );
}
