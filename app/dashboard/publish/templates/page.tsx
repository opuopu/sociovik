'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORM_PUBLISH_CONFIG, type PostTemplate, type TemplateType } from '@/lib/publish';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { SkeletonGrid } from '@/components/ux/skeleton';
import { MotionList } from '@/components/ux/motion-list';
import { RowIconButton } from '@/components/publish/post-row';
import {
  Layers, Plus, Trash2, Edit3, Copy, Search,
  Hash, MessageSquare, Zap, BookOpen, BarChart3, Star,
} from 'lucide-react';

const TYPE_CONFIG: Record<TemplateType, { label: string; icon: any; color: string; bg: string }> = {
  post:     { label: 'Post template',     icon: BookOpen,      color: 'text-info',   bg: 'bg-info-soft' },
  caption:  { label: 'Caption template',  icon: MessageSquare, color: 'text-success',  bg: 'bg-success-soft' },
  hashtag:  { label: 'Hashtag set',       icon: Hash,          color: 'text-accent-foreground', bg: 'bg-accent' },
  cta:      { label: 'CTA Template',      icon: Zap,           color: 'text-warning', bg: 'bg-warning-soft' },
  campaign: { label: 'Campaign template', icon: BarChart3,     color: 'text-primary',   bg: 'bg-primary/10' },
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
  const [loadError, setLoadError] = useState<string | null>(null);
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
      setLoadError(error.message);
      toast({ title: 'Could not load templates', description: error.message, variant: 'destructive' });
    } else {
      setLoadError(null);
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
    toast({ title: `${STARTER_TEMPLATES.length} starter templates added`, variant: 'success' });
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
    toast({ title: editTemplate ? 'Template updated' : 'Template created', variant: 'success' });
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
    toast({ title: 'Template duplicated', variant: 'success' });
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
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Templates"
        description="Reusable post, caption, hashtag, CTA, and campaign templates"
        actions={
          <>
            {templates.length === 0 && (
              <Button variant="outline" onClick={handleSeed}>
                <Layers className="mr-1.5 h-4 w-4" />Load Starter Templates
              </Button>
            )}
            <Button onClick={openCreate}>
              <Plus className="mr-1.5 h-4 w-4" />New Template
            </Button>
          </>
        }
      />

      <div className="space-y-6">
        {/* Type summary */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-5 [&>:last-child:nth-child(odd)]:col-span-2 xl:[&>:last-child:nth-child(odd)]:col-span-1">
          {(Object.entries(TYPE_CONFIG) as [TemplateType, any][]).map(([type, cfg]) => (
            <button key={type} onClick={() => setFilterType(filterType === type ? 'all' : type)} aria-pressed={filterType === type}
              className={`flex min-h-[72px] items-center gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${filterType === type ? 'border-primary bg-accent' : 'border-border/70 bg-card hover:bg-secondary'}`}>
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${cfg.bg}`}>
                <cfg.icon className={`h-5 w-5 ${cfg.color}`} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-lg font-bold leading-tight tabular-nums text-foreground">{byType[type] ?? 0}</p>
                <p className="truncate text-xs capitalize text-muted-foreground">{type}</p>
              </div>
            </button>
          ))}
        </div>

        {/* Filters */}
        <div className="relative sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search templates…" aria-label="Search templates" className="h-10 pl-9" />
        </div>

        {loading ? (
          <SkeletonGrid count={3} />
        ) : loadError ? (
          <ErrorState title="Could not load templates" message={loadError} onRetry={loadTemplates} />
        ) : filtered.length === 0 ? (
          templates.length === 0 ? (
            <EmptyState
              icon={Layers}
              title="No templates yet"
              description="Save the posts you reuse, or start from a few ready-made ones."
              actionLabel="Create first template"
              onAction={openCreate}
            />
          ) : (
            <EmptyState icon={Search} title="No results match your filters" />
          )
        ) : (
          <MotionList className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((tmpl) => {
              const tc = TYPE_CONFIG[tmpl.template_type];
              return (
                <div key={tmpl.id} className="flex flex-col rounded-xl border border-border/70 bg-card shadow-card transition-shadow hover:shadow-card-hover">
                  <div className="flex-1 p-4">
                    <div className="mb-3 flex items-start gap-3">
                      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${tc.bg}`}>
                        <tc.icon className={`h-5 w-5 ${tc.color}`} aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-foreground">{tmpl.name}</p>
                        <span className={`mt-0.5 inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${tc.bg} ${tc.color}`}>{tc.label}</span>
                      </div>
                      {tmpl.use_count > 0 && (
                        <div className="flex items-center gap-1 text-xs font-semibold text-warning">
                          <Star className="h-3.5 w-3.5" aria-hidden="true" />{tmpl.use_count}
                        </div>
                      )}
                    </div>
                    <p className="line-clamp-3 text-sm leading-relaxed text-muted-foreground">{tmpl.content}</p>
                    {tmpl.platforms.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {tmpl.platforms.slice(0, 3).map((p) => (
                          <span key={p} className="rounded-md bg-muted px-2 py-0.5 text-xs capitalize text-muted-foreground">{p}</span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 border-t border-border/70 p-3">
                    <Button variant="outline" size="sm" className="h-10 flex-1" onClick={() => openEdit(tmpl)}>
                      <Edit3 className="mr-1.5 h-4 w-4" />Edit
                    </Button>
                    <RowIconButton label="Duplicate template" onClick={() => handleDuplicate(tmpl)}>
                      <Copy className="h-4 w-4" />
                    </RowIconButton>
                    <RowIconButton label="Delete template" danger onClick={() => handleDelete(tmpl.id)}>
                      <Trash2 className="h-4 w-4" />
                    </RowIconButton>
                  </div>
                </div>
              );
            })}
          </MotionList>
        )}
      </div>

      {/* Create/Edit Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>{editTemplate ? 'Edit Template' : 'New Template'}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-sm font-semibold text-foreground mb-1.5 block">Name *</label>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Template name" className="h-10" />
              </div>
              <div>
                <label className="text-sm font-semibold text-foreground mb-1.5 block">Type</label>
                <Select value={form.template_type} onValueChange={(v) => setForm({ ...form, template_type: v as TemplateType })}>
                  <SelectTrigger className="h-10 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.entries(TYPE_CONFIG) as [TemplateType, any][]).map(([t, c]) => <SelectItem key={t} value={t}>{c.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground mb-1.5 block">Content *</label>
              <textarea value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })}
                placeholder="Template content. Use [PLACEHOLDERS] for dynamic values."
                className="w-full px-3 py-2 border border-input bg-background rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-ring min-h-[120px]" />
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground mb-2 block">Platforms</label>
              <div className="flex flex-wrap gap-2">
                {Object.entries(PLATFORM_PUBLISH_CONFIG).map(([p, m]) => (
                  <button key={p} onClick={() => togglePlatform(p)} aria-pressed={form.platforms.includes(p)}
                    className={`min-h-[40px] px-3 rounded-lg text-sm font-medium border transition-colors ${form.platforms.includes(p) ? 'border-primary bg-accent text-accent-foreground' : 'border-input text-muted-foreground hover:bg-secondary'}`}>
                    {m.label.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground mb-1.5 block">Tags</label>
              <Input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })}
                placeholder="launch, product, marketing (comma-separated)" className="h-10 text-sm" />
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="h-10 flex-1" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button className="h-10 flex-1" onClick={handleSave} pending={saving} disabled={!form.name.trim() || !form.content.trim()}>
                {editTemplate ? 'Update' : 'Create'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
