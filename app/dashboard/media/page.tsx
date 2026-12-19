'use client';

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { ACCEPTED_MEDIA } from '@/lib/media-checks';
import { deleteMedia, uploadMedia } from '@/lib/media-upload';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  Image, Upload, Search, RefreshCw, Grid, List, Tag, Film,
  FileText, Music, File, Link as LinkIcon, Trash2, X, AlertCircle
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
  image:    { bg: 'bg-blue-50',   text: 'text-blue-600' },
  video:    { bg: 'bg-purple-50', text: 'text-purple-600' },
  document: { bg: 'bg-orange-50', text: 'text-orange-600' },
  audio:    { bg: 'bg-green-50',  text: 'text-green-600' },
  other:    { bg: 'bg-gray-50',   text: 'text-gray-600' },
};

function formatBytes(bytes: number | null): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function MediaPage() {
  const { user } = useAuth();
  const { workspace, canDo } = useWorkspace();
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
    const result = await uploadMedia(files, user.id, workspace.id, setUploadPercent);
    setUploading(false);
    setErrors(result.errors);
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
      className={`p-6 lg:p-8 max-w-6xl animate-fade-in rounded-xl ${dragging ? 'ring-2 ring-inset ring-blue-500 bg-blue-50/40' : ''}`}
      onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef} type="file" multiple accept={ACCEPTED_MEDIA} className="hidden" aria-label="Upload media files"
        onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; handleFiles(files); }}
      />
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Image className="w-6 h-6 text-blue-600" /> Media Library
          </h1>
          <p className="text-gray-500 mt-1 text-sm">{items.length} assets in your workspace.</p>
        </div>
        {canUpload && (
          <div className="flex gap-2">
            <Button variant="outline" className="h-9 border-gray-200" onClick={() => { setAddError(''); setAddOpen(true); }}>
              <LinkIcon className="w-4 h-4 mr-1.5" /> Add by URL
            </Button>
            <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
              {uploading ? <RefreshCw className="w-4 h-4 mr-1.5 animate-spin" /> : <Upload className="w-4 h-4 mr-1.5" />}
              {uploading ? `Uploading… ${uploadPercent}%` : 'Upload'}
            </Button>
          </div>
        )}
      </div>

      {canUpload && (
        <p className="text-xs text-gray-500 mb-4">
          Drag files anywhere onto this page, or use Upload. JPEG, PNG, WebP, GIF, MP4 or MOV, up to 1 GB each. Anyone with a file&apos;s link can open it.
        </p>
      )}
      {errors.length > 0 && (
        <div role="alert" className="flex items-start gap-2 p-3 mb-4 bg-red-50 rounded-lg text-sm text-red-700">
          <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <ul className="flex-1 min-w-0 space-y-1 break-words">{errors.map((msg, i) => <li key={i}>{msg}</li>)}</ul>
          <button onClick={() => setErrors([])} aria-label="Dismiss errors"><X className="w-4 h-4" /></button>
        </div>
      )}
      {notice && (
        <div role="status" className="flex items-start gap-2 p-3 mb-4 bg-green-50 rounded-lg text-sm text-green-700">
          <span className="flex-1 min-w-0 break-words">{notice}</span>
          <button onClick={() => setNotice('')} aria-label="Dismiss message"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        {[
          { label: 'Images', count: typeCounts.image, bg: 'bg-blue-50', text: 'text-blue-700', icon: Image },
          { label: 'Videos', count: typeCounts.video, bg: 'bg-purple-50', text: 'text-purple-700', icon: Film },
          { label: 'Documents', count: typeCounts.document, bg: 'bg-orange-50', text: 'text-orange-700', icon: FileText },
          { label: 'AI Generated', count: typeCounts.ai, bg: 'bg-green-50', text: 'text-green-700', icon: Tag },
        ].map((s) => (
          <Card key={s.label} className="border-gray-100 shadow-none">
            <CardContent className="p-4">
              <div className={`w-8 h-8 ${s.bg} rounded-lg flex items-center justify-center mb-2`}>
                <s.icon className={`w-4 h-4 ${s.text}`} />
              </div>
              <p className="text-xl font-bold text-gray-900">{s.count}</p>
              <p className="text-xs text-gray-500">{s.label}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-3 mb-5">
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input placeholder="Search media..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 h-9 border-gray-200 text-sm" />
        </div>
        <Select value={filterType} onValueChange={setFilterType}>
          <SelectTrigger className="h-9 border-gray-200 w-32 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            <SelectItem value="image">Images</SelectItem>
            <SelectItem value="video">Video</SelectItem>
            <SelectItem value="document">Documents</SelectItem>
            <SelectItem value="audio">Audio</SelectItem>
          </SelectContent>
        </Select>
        <div className="flex items-center border border-gray-200 rounded-lg overflow-hidden">
          <button onClick={() => setViewMode('grid')} className={`p-2 ${viewMode === 'grid' ? 'bg-blue-600 text-white' : 'text-gray-400 hover:bg-gray-50'}`}><Grid className="w-4 h-4" /></button>
          <button onClick={() => setViewMode('list')} className={`p-2 ${viewMode === 'list' ? 'bg-blue-600 text-white' : 'text-gray-400 hover:bg-gray-50'}`}><List className="w-4 h-4" /></button>
        </div>
        <Button variant="outline" size="sm" onClick={loadItems} className="h-9 border-gray-200">
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-16 h-16 bg-blue-50 rounded-2xl flex items-center justify-center mb-4">
            <Image className="w-8 h-8 text-blue-300" />
          </div>
          <p className="text-base font-semibold text-gray-700 mb-1">{search ? 'No media found' : 'No media yet'}</p>
          <p className="text-sm text-gray-400 mb-4">Upload images and videos to your workspace library.</p>
          {canUpload && !search && (
            <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
              <Upload className="w-4 h-4 mr-1.5" /> Upload First Asset
            </Button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
          {filtered.map((item) => {
            const ft = item.file_type ?? 'other';
            const TypeIcon = TYPE_ICONS[ft] ?? File;
            const tc = TYPE_COLORS[ft];
            return (
              <div key={item.id} className="group relative bg-white border border-gray-100 rounded-xl overflow-hidden hover:shadow-sm hover:border-blue-100 transition-all">
                {ft === 'image' ? (
                  <div className="aspect-square bg-gray-50 relative overflow-hidden">
                    <img src={item.file_url} alt={item.alt_text ?? item.name} className="w-full h-full object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                  </div>
                ) : (
                  <div className={`aspect-square ${tc.bg} flex items-center justify-center`}>
                    <TypeIcon className={`w-10 h-10 ${tc.text}`} />
                  </div>
                )}
                {canUpload && (
                  <button onClick={() => setToDelete(item)} aria-label={`Delete ${item.name}`}
                    className="absolute top-2 right-2 p-1.5 bg-red-500 text-white rounded-lg opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <div className="p-2">
                  <p className="text-xs font-medium text-gray-900 truncate">{item.name}</p>
                  <p className="text-[10px] text-gray-400">{formatBytes(item.file_size_bytes)}</p>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Card className="border-gray-100 shadow-none">
          <CardContent className="p-0">
            <div className="divide-y divide-gray-50">
              {filtered.map((item) => {
                const ft = item.file_type ?? 'other';
                const TypeIcon = TYPE_ICONS[ft] ?? File;
                const tc = TYPE_COLORS[ft];
                return (
                  <div key={item.id} className="flex items-center gap-4 px-5 py-3 hover:bg-gray-50 transition-colors group">
                    <div className={`w-9 h-9 ${tc.bg} rounded-lg flex items-center justify-center flex-shrink-0`}>
                      <TypeIcon className={`w-4 h-4 ${tc.text}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">{item.name}</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        {item.tags.slice(0, 3).map((tag) => (
                          <span key={tag} className="text-[10px] bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded">{tag}</span>
                        ))}
                      </div>
                    </div>
                    <span className="text-xs text-gray-400">{formatBytes(item.file_size_bytes)}</span>
                    <span className="text-xs text-gray-400 hidden sm:block">
                      {new Date(item.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                    </span>
                    {canUpload && (
                      <button onClick={() => setToDelete(item)} aria-label={`Delete ${item.name}`} className="p-1.5 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-md opacity-0 group-hover:opacity-100 focus:opacity-100 transition-all">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Add Asset Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Add Media by URL</DialogTitle></DialogHeader>
          <div className="space-y-4 mt-2">
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Asset Name *</label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Summer banner 2026" className="h-10 border-gray-200" />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">File URL *</label>
              <Input value={form.file_url} onChange={(e) => setForm({ ...form, file_url: e.target.value })} placeholder="https://example.com/image.jpg" className="h-10 border-gray-200" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Type</label>
                <Select value={form.file_type} onValueChange={(v) => setForm({ ...form, file_type: v as FileType })}>
                  <SelectTrigger className="h-10 border-gray-200"><SelectValue /></SelectTrigger>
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
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Alt Text</label>
                <Input value={form.alt_text} onChange={(e) => setForm({ ...form, alt_text: e.target.value })} placeholder="Descriptive text" className="h-10 border-gray-200" />
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Tags <span className="text-gray-400 font-normal">(comma-separated)</span></label>
              <Input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="summer, banner, campaign" className="h-10 border-gray-200" />
            </div>
            {addError && <p role="alert" className="text-xs text-red-600">{addError}</p>}
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setAddOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleAdd} disabled={!form.name.trim() || !form.file_url.trim() || saving}>
                {saving ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : 'Add Asset'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <Dialog open={!!toDelete} onOpenChange={(open) => { if (!open && !deleting) setToDelete(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Delete this media?</DialogTitle></DialogHeader>
          <p className="text-sm text-gray-600 break-words">
            &quot;{toDelete?.name}&quot; will be deleted. Drafts and scheduled posts that use it will no longer have the file and may fail to publish.
          </p>
          <div className="flex gap-2 pt-1">
            <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setToDelete(null)} disabled={deleting}>Cancel</Button>
            <Button variant="destructive" className="flex-1 h-10" onClick={handleDelete} disabled={deleting}>{deleting ? 'Deleting…' : 'Delete'}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
