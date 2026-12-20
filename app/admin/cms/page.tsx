'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { EmptyState } from '@/components/ux/states';
import { SkeletonCard, SkeletonList } from '@/components/ux/skeleton';
import {
  Save, Eye, EyeOff, FileText, Edit3, Check, Globe,
} from 'lucide-react';

interface CmsPage {
  id: string;
  slug: string;
  title: string;
  content: Record<string, any>;
  meta_title: string | null;
  meta_description: string | null;
  is_published: boolean;
  updated_at: string;
}

// Content keys that the public pages actually read. Pages not listed here
// do not read the CMS, so editing them changes nothing on the site.
const WIRED_KEYS: Record<string, string> = {
  home: 'hero_title, hero_subtitle, hero_cta, features_title, features_subtitle',
  pricing: 'heading, subheading',
  blog: 'heading, subheading',
  careers: 'heading, subheading, positions (list of objects with title, department, location, type)',
};

const PAGE_LABELS: Record<string, string> = {
  home: 'Home', pricing: 'Pricing', blog: 'Blog', careers: 'Careers',
};

export default function AdminCMSPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [pages, setPages] = useState<CmsPage[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPage, setSelectedPage] = useState<CmsPage | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editMetaTitle, setEditMetaTitle] = useState('');
  const [editMetaDesc, setEditMetaDesc] = useState('');
  const [editContentRaw, setEditContentRaw] = useState('');
  const [saving, setSaving] = useState(false);
  const [jsonError, setJsonError] = useState('');
  const [savedId, setSavedId] = useState<string | null>(null);

  useEffect(() => { loadPages(); }, []);

  const loadPages = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('cms_pages')
      .select('*')
      .order('slug');
    if (error) console.error('[CMS] load error:', error.message);
    setPages((data ?? []).filter((p: CmsPage) => p.slug in WIRED_KEYS));
    setLoading(false);
  };

  const selectPage = (page: CmsPage) => {
    setSelectedPage(page);
    setEditTitle(page.title);
    setEditMetaTitle(page.meta_title ?? '');
    setEditMetaDesc(page.meta_description ?? '');
    setEditContentRaw(JSON.stringify(page.content, null, 2));
    setJsonError('');
    setSavedId(null);
  };

  const validateContent = (raw: string): Record<string, any> | null => {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  };

  const handleContentChange = (val: string) => {
    setEditContentRaw(val);
    setJsonError(validateContent(val) ? '' : 'Invalid JSON — check syntax');
  };

  const handleSave = async () => {
    if (!selectedPage) return;
    const parsed = validateContent(editContentRaw);
    if (!parsed) { toast({ title: 'Invalid JSON content', variant: 'destructive' }); return; }
    setSaving(true);
    const { error } = await supabase
      .from('cms_pages')
      .update({
        title: editTitle.trim() || selectedPage.title,
        content: parsed,
        meta_title: editMetaTitle.trim() || null,
        meta_description: editMetaDesc.trim() || null,
      })
      .eq('id', selectedPage.id);
    setSaving(false);
    if (error) {
      toast({ title: 'Error saving', description: error.message, variant: 'destructive' });
    } else {
      setSavedId(selectedPage.id);
      setTimeout(() => setSavedId(null), 3000);
      toast({ title: `"${editTitle}" saved`, variant: 'success' });
      await loadPages();
      // Update local selection
      setSelectedPage((prev) => prev ? { ...prev, title: editTitle, content: parsed, meta_title: editMetaTitle || null, meta_description: editMetaDesc || null } : prev);
    }
  };

  const togglePublish = async (page: CmsPage) => {
    const { error } = await supabase
      .from('cms_pages')
      .update({ is_published: !page.is_published })
      .eq('id', page.id);
    if (error) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    } else {
      toast({ title: page.is_published ? `"${page.title}" unpublished` : `"${page.title}" published`, variant: 'success' });
      setPages((prev) => prev.map((p) => p.id === page.id ? { ...p, is_published: !p.is_published } : p));
      if (selectedPage?.id === page.id) {
        setSelectedPage((prev) => prev ? { ...prev, is_published: !prev.is_published } : prev);
      }
    }
  };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Content Management"
        description="Edit text for the Home, Pricing, Blog and Careers pages"
        actions={
          <Badge variant="outline" className="gap-1.5">
            <Globe className="h-3 w-3" aria-hidden="true" />{pages.filter((p) => p.is_published).length} of {pages.length} published
          </Badge>
        }
      />

      {/* A reload after saving keeps the editor on screen, locked until the fresh data is in. */}
      <LoadingSwap
        loading={loading && pages.length === 0}
        skeleton={
          <div role="status" aria-label="Loading" className="grid grid-cols-1 gap-6 lg:grid-cols-4">
            <SkeletonList count={4} />
            <div className="lg:col-span-3"><SkeletonCard /></div>
          </div>
        }
      >
        <fieldset disabled={loading} className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-4">
          {/* Page list */}
          <div className="grid grid-cols-2 content-start gap-2 lg:col-span-1 lg:grid-cols-1">
            {pages.map((page) => (
              <button
                key={page.id}
                onClick={() => selectPage(page)}
                className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                  selectedPage?.id === page.id
                    ? 'border-primary/30 bg-accent'
                    : 'border-border bg-card hover:bg-muted'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <FileText aria-hidden="true" className={`h-4 w-4 flex-shrink-0 ${selectedPage?.id === page.id ? 'text-primary' : 'text-muted-foreground'}`} />
                  <span className={`text-sm font-medium truncate ${selectedPage?.id === page.id ? 'text-accent-foreground' : 'text-foreground'}`}>
                    {PAGE_LABELS[page.slug] ?? page.title}
                  </span>
                </div>
                <span className={`flex-shrink-0 w-1.5 h-1.5 rounded-full ${page.is_published ? 'bg-success' : 'bg-muted-foreground/40'}`} role="img" aria-label={page.is_published ? 'Published' : 'Draft'} />
              </button>
            ))}
          </div>

          {/* Editor */}
          <div className="min-w-0 lg:col-span-3">
            {selectedPage ? (
              <Card>
                <CardHeader className="border-b border-border pb-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <CardTitle className="flex items-center gap-2">
                      <Edit3 className="h-4 w-4 text-primary" aria-hidden="true" />
                      Editing: {PAGE_LABELS[selectedPage.slug] ?? selectedPage.title}
                    </CardTitle>
                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-muted-foreground">{selectedPage.is_published ? 'Published' : 'Draft'}</span>
                        <Switch
                          checked={selectedPage.is_published}
                          onCheckedChange={() => togglePublish(selectedPage)}
                          aria-label="Published"
                          className="data-[state=checked]:bg-success"
                        />
                      </div>
                      <Button
                        size="sm"
                        className="gap-1.5"
                        pending={saving || loading}
                        onClick={handleSave}
                        disabled={saving || !!jsonError}
                      >
                        {savedId === selectedPage.id ? (
                          <><Check className="h-4 w-4 animate-pop" aria-hidden="true" />Saved</>
                        ) : (
                          <><Save className="h-4 w-4" aria-hidden="true" />Save changes</>
                        )}
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-5 p-5 sm:p-6">
                  {/* Page title */}
                  <div>
                    <Label className="mb-1.5 block text-sm font-medium text-foreground">Page Title</Label>
                    <Input
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      placeholder="Page title..."
                      className="h-10 text-sm"
                    />
                  </div>

                  {/* Meta */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <Label className="mb-1.5 block text-sm font-medium text-foreground">SEO Meta Title</Label>
                      <Input
                        value={editMetaTitle}
                        onChange={(e) => setEditMetaTitle(e.target.value)}
                        placeholder="SEO title..."
                        className="h-10 text-sm"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-sm font-medium text-foreground">SEO Meta Description</Label>
                      <Input
                        value={editMetaDesc}
                        onChange={(e) => setEditMetaDesc(e.target.value)}
                        placeholder="SEO description..."
                        className="h-10 text-sm"
                      />
                    </div>
                  </div>

                  {/* Content JSON editor */}
                  <div>
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3">
                      <Label className="text-sm font-medium text-foreground">Page Content (JSON)</Label>
                      {jsonError && (
                        <span className="text-xs text-destructive" role="alert">{jsonError}</span>
                      )}
                    </div>
                    <Textarea
                      value={editContentRaw}
                      onChange={(e) => handleContentChange(e.target.value)}
                      rows={16}
                      className={`font-mono text-xs resize-none ${jsonError ? 'border-destructive focus-visible:ring-destructive' : ''}`}
                      spellCheck={false}
                    />
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      {WIRED_KEYS[selectedPage.slug]
                        ? `Published text from these keys is shown on the public page: ${WIRED_KEYS[selectedPage.slug]}. Values are shown as plain text; HTML is not rendered. Other keys are not used.`
                        : 'The public page for this slug does not read this content yet, so saving changes here has no effect on the site.'}
                    </p>
                  </div>

                  {/* Last updated */}
                  <p className="text-xs text-muted-foreground">
                    Last updated: {new Date(selectedPage.updated_at).toLocaleString('en-IN')}
                  </p>
                </CardContent>
              </Card>
            ) : (
              <Card>
                <EmptyState icon={FileText} title="Select a page to edit" description="Choose a page from the list" />
              </Card>
            )}
          </div>
        </fieldset>
      </LoadingSwap>
    </PageContainer>
  );
}
