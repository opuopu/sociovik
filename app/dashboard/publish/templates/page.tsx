'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORM_PUBLISH_CONFIG, type PostTemplate, type TemplateType } from '@/lib/publish';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  Layers, Plus, Trash2, Edit3, Copy, Search, RefreshCw,
  Hash, MessageSquare, Zap, BookOpen, BarChart3, Star,
} from 'lucide-react';

const TYPE_CONFIG: Record<TemplateType, { label: string; icon: any; color: string; bg: string }> = {
  post:     { label: 'Post Template',     icon: BookOpen,      color: 'text-blue-600',   bg: 'bg-blue-50' },
  caption:  { label: 'Caption Template',  icon: MessageSquare, color: 'text-green-600',  bg: 'bg-green-50' },
  hashtag:  { label: 'Hashtag Set',       icon: Hash,          color: 'text-purple-600', bg: 'bg-purple-50' },
  cta:      { label: 'CTA Template',      icon: Zap,           color: 'text-orange-600', bg: 'bg-orange-50' },
  campaign: { label: 'Campaign Template', icon: BarChart3,     color: 'text-teal-600',   bg: 'bg-teal-50' },
};

const STARTER_TEMPLATES = [
  { name: 'Product Launch Post', template_type: 'post' as TemplateType, content: '🚀 Excited to announce [PRODUCT NAME]!\n\n[VALUE PROPOSITION]\n\n✅ [FEATURE 1]\n✅ [FEATURE 2]\n✅ [FEATURE 3]\n\nAvailable now at [LINK]\n\n#launch #product #announcement', platforms: ['instagram', 'linkedin', 'twitter'], tags: ['launch', 'product'] },
  { name: 'Engagement Question', template_type: 'caption' as TemplateType, content: '💬 [QUESTION TO YOUR AUDIENCE]?\n\nDrop your answer in the comments below! 👇\n\nWe read every single reply.', platforms: ['instagram', 'facebook', 'threads'], tags: ['engagement'] },
  { name: 'Marketing Hashtags', template_type: 'hashtag' as TemplateType, content: '#marketing #digitalmarketing #socialmedia #contentstrategy #brandstrategy #growth #entrepreneur #business #branding #contentcreator', platforms: ['instagram', 'twitter'], tags: ['marketing'] },
  { name: 'Shop Now CTA',       template_type: 'cta' as TemplateType, content: '👆 Link in bio to shop now | Free shipping on orders over ₹999 | Use code SAVE10 for 10% off', platforms: ['instagram'], tags: ['cta', 'ecommerce'] },
  { name: 'Behind the Scenes',  template_type: 'post' as TemplateType, content: '👀 Behind the scenes at [COMPANY]\n\n[DESCRIPTION OF WHAT\'S HAPPENING]\n\nThis is what it takes to [OUTCOME].\n\n[CALL TO ACTION]', platforms: ['instagram', 'linkedin', 'tiktok'], tags: ['bts', 'authentic'] },
];

export default function TemplatesPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();

  const [templates, setTemplates] = useState<PostTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [editTemplate, setEditTemplate] = useState<PostTemplate | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '', template_type: 'post' as TemplateType,
    content: '', platforms: [] as string[], tags: '',
  });

  const loadTemplates = async () => {
    if (!workspace) return;
    const { data, error } = await supabase.from('post_templates').select('*').eq('workspace_id', workspace.id).order('created_at', { ascending: false });
    if (error) {
      toast({ title: 'Could not load templates', description: error.message, variant: 'destructive' });
    } else {
      setTemplates((data ?? []) as PostTemplate[]);
    }
    setLoading(false);
  };

  useEffect(() => { loadTemplates(); }, [workspace]);

  const handleSeed = async () => {
    if (!workspace) return;
    const { error } = await supabase.from('post_templates').insert(
      STARTER_TEMPLATES.map((tmpl) => ({ ...tmpl, workspace_id: workspace.id }))
    );
    if (error) {
      toast({ title: 'Could not add starter templates', description: error.message, variant: 'destructive' });
      return;
    }
    loadTemplates();
    toast({ title: `${STARTER_TEMPLATES.length} starter templates added` });
  };

  const openCreate = () => {
    setEditTemplate(null);
    setForm({ name: '', template_type: 'post', content: '', platforms: [], tags: '' });
    setCreateOpen(true);
  };

  const openEdit = (tmpl: PostTemplate) => {
    setEditTemplate(tmpl);
    setForm({ name: tmpl.name, template_type: tmpl.template_type, content: tmpl.content, platforms: tmpl.platforms, tags: tmpl.tags.join(', ') });
    setCreateOpen(true);
  };

  const handleSave = async () => {
    if (!workspace || !form.name.trim() || !form.content.trim()) return;
    setSaving(true);
    const payload = {
      workspace_id: workspace.id,
      name: form.name,
      template_type: form.template_type,
      content: form.content,
      platforms: form.platforms,
      tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
      is_active: true,
    };
    let errMsg: string | null = null;
    if (editTemplate) {
      const { data, error } = await supabase.from('post_templates').update(payload).eq('id', editTemplate.id).select('id');
      if (error) errMsg = error.message;
      else if (!data || data.length === 0) errMsg = 'No template was updated.';
    } else {
      const { error } = await supabase.from('post_templates').insert(payload);
      if (error) errMsg = error.message;
    }
    setSaving(false);
    if (errMsg) {
      toast({ title: 'Could not save template', description: errMsg, variant: 'destructive' });
      return;
    }
    setCreateOpen(false);
    loadTemplates();
    toast({ title: editTemplate ? 'Template updated' : 'Template created' });
  };

  const handleDelete = async (id: string) => {
    const { data, error } = await supabase.from('post_templates').delete().eq('id', id).select('id');
    if (error || !data || data.length === 0) {
      toast({ title: 'Could not delete template', description: error?.message ?? 'No template was deleted.', variant: 'destructive' });
      return;
    }
    loadTemplates();
    toast({ title: 'Template deleted' });
  };

  const handleDuplicate = async (tmpl: PostTemplate) => {
    if (!workspace) return;
    const { error } = await supabase.from('post_templates').insert({
      workspace_id: workspace.id,
      name: `${tmpl.name} (Copy)`,
      template_type: tmpl.template_type,
      content: tmpl.content,
      platforms: tmpl.platforms,
      tags: tmpl.tags,
    });
    if (error) {
      toast({ title: 'Could not duplicate template', description: error.message, variant: 'destructive' });
      return;
    }
    loadTemplates();
    toast({ title: 'Template duplicated' });
  };

  const togglePlatform = (p: string) => {
    setForm((f) => ({
      ...f,
      platforms: f.platforms.includes(p) ? f.platforms.filter((x) => x !== p) : [...f.platforms, p],
    }));
  };

  const filtered = templates.filter((t) => {
    const matchSearch = !search || t.name.toLowerCase().includes(search.toLowerCase()) || t.content.toLowerCase().includes(search.toLowerCase());
    const matchType = filterType === 'all' || t.template_type === filterType;
    return matchSearch && matchType;
  });

  const byType = Object.keys(TYPE_CONFIG).reduce((acc, type) => {
    acc[type] = templates.filter((t) => t.template_type === type).length;
    return acc;
  }, {} as Record<string, number>);

  return (
    <div className="p-6 lg:p-8 max-w-6xl animate-fade-in space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Templates</h1>
          <p className="text-xs text-gray-500 mt-0.5">Reusable post, caption, hashtag, CTA, and campaign templates</p>
        </div>
        <div className="flex gap-2">
          {templates.length === 0 && (
            <Button variant="outline" size="sm" className="h-9 border-gray-200 text-xs" onClick={handleSeed}>
              <Layers className="w-4 h-4 mr-1.5" />Load Starter Templates
            </Button>
          )}
          <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" onClick={openCreate}>
            <Plus className="w-4 h-4 mr-1.5" />New Template
          </Button>
        </div>
      </div>

      {/* Type summary */}
      <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
        {(Object.entries(TYPE_CONFIG) as [TemplateType, any][]).map(([type, cfg]) => (
          <button key={type} onClick={() => setFilterType(filterType === type ? 'all' : type)}
            className={`p-3 rounded-xl border text-center transition-all ${filterType === type ? 'border-blue-500 bg-blue-50' : 'border-gray-100 bg-white hover:border-gray-200'}`}>
            <div className={`w-8 h-8 ${cfg.bg} rounded-lg flex items-center justify-center mx-auto mb-1.5`}>
              <cfg.icon className={`w-4 h-4 ${cfg.color}`} />
            </div>
            <p className="text-xs font-semibold text-gray-900">{byType[type] ?? 0}</p>
            <p className="text-[10px] text-gray-400">{type}</p>
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="flex gap-3">
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search templates…" className="pl-9 h-9 border-gray-200 text-sm" />
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <Layers className="w-12 h-12 text-gray-200 mb-3" />
          <p className="text-sm text-gray-400 mb-3">{templates.length === 0 ? 'No templates yet' : 'No results match your filters'}</p>
          {templates.length === 0 && (
            <Button size="sm" className="bg-blue-600 hover:bg-blue-700 text-white h-9" onClick={openCreate}>
              <Plus className="w-4 h-4 mr-1.5" />Create First Template
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((tmpl) => {
            const tc = TYPE_CONFIG[tmpl.template_type];
            return (
              <div key={tmpl.id} className="bg-white border border-gray-100 rounded-xl hover:shadow-md transition-all group flex flex-col">
                <div className="p-4 flex-1">
                  <div className="flex items-start gap-3 mb-3">
                    <div className={`w-9 h-9 ${tc.bg} rounded-xl flex items-center justify-center flex-shrink-0`}>
                      <tc.icon className={`w-4 h-4 ${tc.color}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-900 truncate">{tmpl.name}</p>
                      <Badge className={`text-[10px] ${tc.bg} ${tc.color} border-0 mt-0.5`}>{tc.label}</Badge>
                    </div>
                    {tmpl.use_count > 0 && (
                      <div className="flex items-center gap-1 text-xs text-amber-600">
                        <Star className="w-3 h-3" />{tmpl.use_count}
                      </div>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 line-clamp-3 leading-relaxed">{tmpl.content}</p>
                  {tmpl.platforms.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-2">
                      {tmpl.platforms.slice(0, 3).map((p) => (
                        <span key={p} className="text-[10px] px-1.5 py-0.5 rounded-md bg-gray-100 text-gray-500 capitalize">{p}</span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="border-t border-gray-50 p-3 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                  <Button variant="outline" size="sm" className="flex-1 h-8 border-gray-200 text-xs" onClick={() => openEdit(tmpl)}>
                    <Edit3 className="w-3 h-3 mr-1" />Edit
                  </Button>
                  <Button variant="outline" size="sm" className="h-8 border-gray-200 text-xs" onClick={() => handleDuplicate(tmpl)}>
                    <Copy className="w-3 h-3" />
                  </Button>
                  <Button variant="outline" size="sm" className="h-8 border-red-200 text-red-500 hover:bg-red-50 text-xs" onClick={() => handleDelete(tmpl.id)}>
                    <Trash2 className="w-3 h-3" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create/Edit Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>{editTemplate ? 'Edit Template' : 'New Template'}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Name *</label>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Template name" className="h-10 border-gray-200" />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Type</label>
                <Select value={form.template_type} onValueChange={(v) => setForm({ ...form, template_type: v as TemplateType })}>
                  <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.entries(TYPE_CONFIG) as [TemplateType, any][]).map(([t, c]) => <SelectItem key={t} value={t}>{c.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Content *</label>
              <textarea value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })}
                placeholder="Template content. Use [PLACEHOLDERS] for dynamic values."
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-[120px]" />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-2 block">Platforms</label>
              <div className="flex flex-wrap gap-2">
                {Object.entries(PLATFORM_PUBLISH_CONFIG).map(([p, m]) => (
                  <button key={p} onClick={() => togglePlatform(p)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${form.platforms.includes(p) ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-500 hover:border-gray-300'}`}>
                    {m.label.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Tags</label>
              <Input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })}
                placeholder="launch, product, marketing (comma-separated)" className="h-10 border-gray-200 text-sm" />
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleSave} disabled={saving || !form.name.trim() || !form.content.trim()}>
                {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : editTemplate ? 'Update' : 'Create'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
