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
import {
  Loader2, Save, Eye, EyeOff, FileText, Edit3, Check, Globe,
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
      toast({ title: `"${editTitle}" saved` });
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
      toast({ title: page.is_published ? `"${page.title}" unpublished` : `"${page.title}" published` });
      setPages((prev) => prev.map((p) => p.id === page.id ? { ...p, is_published: !p.is_published } : p));
      if (selectedPage?.id === page.id) {
        setSelectedPage((prev) => prev ? { ...prev, is_published: !prev.is_published } : prev);
      }
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white border-b border-gray-100 px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-gray-900">Content Management</h1>
            <p className="text-sm text-gray-500">Edit text for the Home, Pricing, Blog and Careers pages</p>
          </div>
          <Badge variant="outline" className="gap-1.5">
            <Globe className="w-3 h-3" />{pages.filter((p) => p.is_published).length} of {pages.length} published
          </Badge>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-6 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* Page list */}
          <div className="lg:col-span-1 space-y-1.5">
            {pages.map((page) => (
              <button
                key={page.id}
                onClick={() => selectPage(page)}
                className={`w-full text-left px-3 py-2.5 rounded-lg border transition-all flex items-center justify-between gap-2 ${
                  selectedPage?.id === page.id
                    ? 'border-blue-200 bg-blue-50'
                    : 'border-gray-100 bg-white hover:border-gray-200'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className={`w-3.5 h-3.5 flex-shrink-0 ${selectedPage?.id === page.id ? 'text-blue-600' : 'text-gray-400'}`} />
                  <span className={`text-sm font-medium truncate ${selectedPage?.id === page.id ? 'text-blue-700' : 'text-gray-700'}`}>
                    {PAGE_LABELS[page.slug] ?? page.title}
                  </span>
                </div>
                <span className={`flex-shrink-0 w-1.5 h-1.5 rounded-full ${page.is_published ? 'bg-green-400' : 'bg-gray-300'}`} />
              </button>
            ))}
          </div>

          {/* Editor */}
          <div className="lg:col-span-3">
            {selectedPage ? (
              <Card className="border-gray-100 shadow-none">
                <CardHeader className="pb-4 border-b border-gray-50">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base font-semibold text-gray-900 flex items-center gap-2">
                      <Edit3 className="w-4 h-4 text-blue-600" />
                      Editing: {PAGE_LABELS[selectedPage.slug] ?? selectedPage.title}
                    </CardTitle>
                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-gray-500">{selectedPage.is_published ? 'Published' : 'Draft'}</span>
                        <Switch
                          checked={selectedPage.is_published}
                          onCheckedChange={() => togglePublish(selectedPage)}
                          className="data-[state=checked]:bg-green-500"
                        />
                      </div>
                      <Button
                        size="sm"
                        className="gap-1.5 bg-blue-600 hover:bg-blue-700 text-white h-8 text-xs"
                        onClick={handleSave}
                        disabled={saving || !!jsonError}
                      >
                        {saving ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : savedId === selectedPage.id ? (
                          <><Check className="w-3 h-3" />Saved</>
                        ) : (
                          <><Save className="w-3 h-3" />Save changes</>
                        )}
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-5 space-y-5">
                  {/* Page title */}
                  <div>
                    <Label className="text-xs font-medium text-gray-600 mb-1.5 block">Page Title</Label>
                    <Input
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      placeholder="Page title..."
                      className="h-9 text-sm"
                    />
                  </div>

                  {/* Meta */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <Label className="text-xs font-medium text-gray-600 mb-1.5 block">SEO Meta Title</Label>
                      <Input
                        value={editMetaTitle}
                        onChange={(e) => setEditMetaTitle(e.target.value)}
                        placeholder="SEO title..."
                        className="h-9 text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-medium text-gray-600 mb-1.5 block">SEO Meta Description</Label>
                      <Input
                        value={editMetaDesc}
                        onChange={(e) => setEditMetaDesc(e.target.value)}
                        placeholder="SEO description..."
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  {/* Content JSON editor */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <Label className="text-xs font-medium text-gray-600">Page Content (JSON)</Label>
                      {jsonError && (
                        <span className="text-xs text-red-500">{jsonError}</span>
                      )}
                    </div>
                    <Textarea
                      value={editContentRaw}
                      onChange={(e) => handleContentChange(e.target.value)}
                      rows={16}
                      className={`font-mono text-xs resize-none ${jsonError ? 'border-red-300 focus-visible:ring-red-300' : ''}`}
                      spellCheck={false}
                    />
                    <p className="text-xs text-gray-400 mt-1.5">
                      {WIRED_KEYS[selectedPage.slug]
                        ? `Published text from these keys is shown on the public page: ${WIRED_KEYS[selectedPage.slug]}. Values are shown as plain text; HTML is not rendered. Other keys are not used.`
                        : 'The public page for this slug does not read this content yet, so saving changes here has no effect on the site.'}
                    </p>
                  </div>

                  {/* Last updated */}
                  <p className="text-xs text-gray-400">
                    Last updated: {new Date(selectedPage.updated_at).toLocaleString('en-IN')}
                  </p>
                </CardContent>
              </Card>
            ) : (
              <Card className="border-gray-100 shadow-none">
                <CardContent className="py-20 text-center">
                  <FileText className="w-10 h-10 text-gray-200 mx-auto mb-3" />
                  <p className="text-sm text-gray-400 font-medium">Select a page to edit</p>
                  <p className="text-xs text-gray-300 mt-1">Choose from the list on the left</p>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
