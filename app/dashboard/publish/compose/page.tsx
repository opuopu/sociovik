'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { publishPost } from '@/lib/social';
import {
  PLATFORM_PUBLISH_CONFIG, MEDIA_REQUIRED_PLATFORMS,
  toLocalInputValue, localInputToUtcIso, nextFreeSlot,
  type SocialAccount, type PostTemplate,
} from '@/lib/publish';
import { ACCEPTED_MEDIA, isVideoUrl, mediaProblems } from '@/lib/media-checks';
import { PostingTimes } from '@/components/ai/posting-times';
import { uploadMedia } from '@/lib/media-upload';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import {
  Send, Sparkles, ChevronDown, Image as ImageIcon, Link as LinkIcon,
  Hash, Eye, Layers, Zap, CheckCircle,
  RefreshCw, Plus, X, Calendar, AlignLeft, Globe, User,
  AlertCircle, Save, Copy, ArrowRight, Upload,
} from 'lucide-react';
import Link from 'next/link';

// ── Platform limits ────────────────────────────────────────────────────────────
const CHAR_LIMITS: Record<string, number> = Object.fromEntries(
  Object.entries(PLATFORM_PUBLISH_CONFIG).map(([k, v]) => [k, v.maxChars]),
);

// ── Platform-specific mock preview ────────────────────────────────────────────
function PlatformPreview({ platform, content, mediaUrls, accountName }: {
  platform: string; content: string; mediaUrls: string[]; accountName: string;
}) {
  const meta = PLATFORM_PUBLISH_CONFIG[platform];
  const truncated = content.length > 280 ? content.slice(0, 277) + '...' : content;

  return (
    <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
      {/* Mock header */}
      <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100">
        <div className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold"
          style={{ backgroundColor: meta?.color ?? '#6b7280' }}>
          {accountName?.[0]?.toUpperCase() ?? 'A'}
        </div>
        <div>
          <p className="text-xs font-semibold text-gray-900">{accountName || 'Your Account'}</p>
          <p className="text-[10px] text-gray-400">{meta?.label ?? platform} · Now</p>
        </div>
      </div>
      {/* Content */}
      <div className="px-4 py-3">
        {mediaUrls.length > 0 ? (
          <div className="rounded-xl overflow-hidden mb-3 bg-gray-100 aspect-square flex items-center justify-center">
            {isVideoUrl(mediaUrls[0]) ? (
              <video key={mediaUrls[0]} src={mediaUrls[0]} muted controls preload="metadata" className="w-full h-full object-cover" />
            ) : (
              <img key={mediaUrls[0]} src={mediaUrls[0]} alt="" className="w-full h-full object-cover" onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }} />
            )}
          </div>
        ) : (
          platform === 'twitter' || platform === 'threads' ? null : (
            <div className="rounded-xl bg-gray-50 aspect-video flex items-center justify-center mb-3">
              <ImageIcon className="w-8 h-8 text-gray-200" />
            </div>
          )
        )}
        <p className="text-xs text-gray-800 whitespace-pre-wrap leading-relaxed">
          {content ? (platform === 'twitter' ? truncated : content) : (
            <span className="text-gray-300 italic">Start typing to see preview…</span>
          )}
        </p>
      </div>
      {/* Actions */}
      <div className="flex items-center justify-between px-4 py-2 border-t border-gray-50">
        {platform === 'twitter' && (
          <div className="flex gap-4 text-[10px] text-gray-400">
            <span>♡ 0</span><span>↩ 0</span><span>↗ 0</span>
          </div>
        )}
        {platform === 'instagram' && (
          <div className="flex gap-3 text-[10px] text-gray-400">
            <span>♡ Like</span><span>💬 Comment</span><span>↗ Share</span>
          </div>
        )}
        {platform === 'linkedin' && (
          <div className="flex gap-3 text-[10px] text-gray-400">
            <span>👍 Like</span><span>💬 Comment</span><span>↗ Repost</span>
          </div>
        )}
      </div>
      {platform === 'twitter' && content && (
        <div className="px-4 pb-2 text-[10px]">
          <span className={content.length > CHAR_LIMITS.twitter ? 'text-red-500 font-semibold' : 'text-gray-400'}>
            {CHAR_LIMITS.twitter - content.length} characters remaining
          </span>
        </div>
      )}
    </div>
  );
}

interface LibraryItem {
  id: string;
  name: string;
  file_url: string;
  file_type: string | null;
  file_size_bytes?: number | null;
}

// ── Main Composer ─────────────────────────────────────────────────────────────
export default function ComposePage() {
  const { user } = useAuth();
  const { workspace, canDo } = useWorkspace();
  const { toast } = useToast();

  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [templates, setTemplates] = useState<PostTemplate[]>([]);
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);
  const [content, setContent] = useState('');
  const [platformCaptions, setPlatformCaptions] = useState<Record<string, string>>({});
  const [useCustomCaptions, setUseCustomCaptions] = useState(false);
  const [mediaUrls, setMediaUrls] = useState<string[]>([]);
  const [newMediaUrl, setNewMediaUrl] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [hashtags, setHashtags] = useState('');
  const [utmSource, setUtmSource] = useState('');
  const [utmMedium, setUtmMedium] = useState('social');
  const [scheduleMode, setScheduleMode] = useState<'now' | 'schedule' | 'queue' | 'draft'>('now');
  const [scheduledAt, setScheduledAt] = useState('');
  const [selectedQueue, setSelectedQueue] = useState('');
  const [queues, setQueues] = useState<{ id: string; name: string }[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [previewPlatform, setPreviewPlatform] = useState('instagram');
  const [showTemplates, setShowTemplates] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [activeSection, setActiveSection] = useState<'content' | 'media' | 'options'>('content');

  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [mediaErrors, setMediaErrors] = useState<string[]>([]);
  const [mediaSizes, setMediaSizes] = useState<Record<string, number>>({});
  const [showLibrary, setShowLibrary] = useState(false);
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryError, setLibraryError] = useState('');

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user || !workspace) return;
    Promise.all([
      supabase.from('social_accounts').select('*').eq('user_id', user.id).eq('is_active', true),
      supabase.from('post_templates').select('*').eq('workspace_id', workspace.id).eq('is_active', true).limit(20),
      supabase.from('post_queues').select('id, name').eq('workspace_id', workspace.id).eq('is_active', true),
    ]).then(([acctRes, tmplRes, queueRes]) => {
      const loadErr = acctRes.error ?? tmplRes.error ?? queueRes.error;
      if (loadErr) toast({ title: 'Could not load compose data', description: loadErr.message, variant: 'destructive' });
      const selectable = (acctRes.data ?? []).filter((a: any) => a.platform !== 'whatsapp');
      setAccounts(selectable);
      setTemplates(tmplRes.data ?? []);
      setQueues(queueRes.data ?? []);
      if (selectable.length > 0) {
        setPreviewPlatform(selectable[0].platform);
      }
    });
  }, [user, workspace]);

  // "Use in post" links carry only a draft id. The draft is read through the normal
  // client, so the same access rules apply as on the Drafts page.
  const draftLoaded = useRef(false);
  useEffect(() => {
    if (!user || !workspace || draftLoaded.current || accounts.length === 0) return;
    const draftId = new URLSearchParams(window.location.search).get('draft');
    draftLoaded.current = true;
    if (!draftId) return;
    (async () => {
      const { data, error } = await supabase.from('ai_drafts').select('id, content, platform').eq('id', draftId).maybeSingle();
      if (error || !data) {
        toast({ title: 'Could not open the draft', description: error?.message ?? 'It was not found, or you do not have access to it.', variant: 'destructive' });
        return;
      }
      setContent(data.content ?? '');
      const match = accounts.find((a) => a.platform === data.platform && (!a.connection_status || a.connection_status === 'connected'));
      if (match) { setSelectedAccounts([match.id]); setPreviewPlatform(match.platform); }
    })();
  }, [user, workspace, accounts]);

  const toggleAccount = (id: string) => {
    setSelectedAccounts((prev) => prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]);
  };

  const insertTemplate = (tmpl: PostTemplate) => {
    const ta = textareaRef.current;
    if (ta) {
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const newContent = content.slice(0, start) + tmpl.content + content.slice(end);
      setContent(newContent);
    } else {
      setContent((c) => c + (c ? '\n\n' : '') + tmpl.content);
    }
    setShowTemplates(false);
    supabase.from('post_templates').update({ use_count: (tmpl.use_count ?? 0) + 1 }).eq('id', tmpl.id);
  };

  const addMediaUrl = () => {
    if (newMediaUrl.trim()) {
      setMediaUrls((prev) => [...prev, newMediaUrl.trim()]);
      setNewMediaUrl('');
    }
  };

  const handleUpload = async (files: File[]) => {
    if (files.length === 0 || uploading) return;
    if (!user || !workspace) { setMediaErrors(['Your workspace is still loading. Try again in a moment.']); return; }
    setMediaErrors([]);
    setUploadPercent(0);
    setUploading(true);
    const result = await uploadMedia(files, user.id, workspace.id, setUploadPercent);
    setUploading(false);
    setMediaErrors(result.errors);
    setMediaSizes((prev) => {
      const next = { ...prev };
      for (const m of result.uploaded) {
        const f = files.find((x) => x.name.slice(0, 200) === m.name);
        if (f) next[m.file_url] = f.size;
      }
      return next;
    });
    setMediaUrls((prev) => [...prev, ...result.uploaded.map((m) => m.file_url)]);
  };

  const openLibrary = async () => {
    if (!workspace) return;
    setShowLibrary(true);
    setLibraryLoading(true);
    setLibraryError('');
    const { data, error } = await supabase.from('media_library')
      .select('id, name, file_url, file_type, file_size_bytes')
      .eq('workspace_id', workspace.id)
      .in('file_type', ['image', 'video'])
      .order('created_at', { ascending: false })
      .limit(100);
    setLibraryLoading(false);
    setLibrary(data ?? []);
    if (error) setLibraryError(`Could not load the library: ${error.message}`);
  };

  const toggleLibraryItem = (item: LibraryItem) => {
    const url = item.file_url;
    if (item.file_size_bytes) setMediaSizes((prev) => ({ ...prev, [url]: item.file_size_bytes as number }));
    setMediaUrls((prev) => prev.includes(url) ? prev.filter((u) => u !== url) : [...prev, url]);
  };

  const buildFinalContent = (base: string) => {
    let final = base;
    if (hashtags.trim()) final += '\n\n' + hashtags.trim();
    return final;
  };

  const buildUtmUrl = (url: string) => {
    if (!url || !utmSource) return url;
    try {
      const u = new URL(url.startsWith('http') ? url : `https://${url}`);
      if (utmSource) u.searchParams.set('utm_source', utmSource);
      if (utmMedium) u.searchParams.set('utm_medium', utmMedium);
      return u.toString();
    } catch {
      return url;
    }
  };

  const mediaItems = mediaUrls.map((url) => ({ url, sizeBytes: mediaSizes[url] ?? null }));
  const captionByPlatform: Record<string, string> = {};
  for (const id of selectedAccounts) {
    const plat = accounts.find((a) => a.id === id)?.platform;
    if (plat) captionByPlatform[plat] = buildFinalContent(useCustomCaptions ? (platformCaptions[plat] ?? content) : content);
  }

  const handlePublish = async () => {
    if (!user || selectedAccounts.length === 0 || !content.trim()) {
      toast({ title: 'Missing required fields', description: 'Select at least one account and add content.', variant: 'destructive' });
      return;
    }
    const targets = selectedAccounts
      .map((id) => accounts.find((a) => a.id === id))
      .filter((a): a is SocialAccount => !!a);

    // ── Validation (nothing is written until all checks pass) ──
    const badAcct = targets.find((a) => a.connection_status && a.connection_status !== 'connected');
    if (badAcct) {
      toast({ title: 'Account needs reconnecting', description: `${badAcct.account_display_name || badAcct.account_username} is not connected. Reconnect it on the Accounts page.`, variant: 'destructive' });
      return;
    }
    if (scheduleMode !== 'draft') {
      const overAcct = targets.find((a) => (useCustomCaptions ? (platformCaptions[a.platform] ?? content) : content).length > (CHAR_LIMITS[a.platform] ?? 3000));
      if (overAcct) {
        toast({ title: 'Text too long', description: `Over the ${PLATFORM_PUBLISH_CONFIG[overAcct.platform]?.label ?? overAcct.platform} limit.`, variant: 'destructive' });
        return;
      }
      const blockedBy = Object.entries(mediaProblems(targets.map((a) => a.platform), mediaItems, captionByPlatform)).find(([, v]) => v.blocking.length > 0);
      if (blockedBy) {
        toast({ title: `${PLATFORM_PUBLISH_CONFIG[blockedBy[0]]?.label ?? blockedBy[0]}: media problem`, description: blockedBy[1].blocking[0], variant: 'destructive' });
        return;
      }
      const needMedia = targets.find((a) => MEDIA_REQUIRED_PLATFORMS.includes(a.platform));
      if (needMedia && mediaUrls.length === 0) {
        toast({ title: 'Media required', description: `${PLATFORM_PUBLISH_CONFIG[needMedia.platform]?.label ?? needMedia.platform} posts need an image or video.`, variant: 'destructive' });
        return;
      }
    }
    let scheduledIso: string | null = null;
    if (scheduleMode === 'schedule') {
      scheduledIso = scheduledAt ? localInputToUtcIso(scheduledAt) : null;
      if (!scheduledIso) { toast({ title: 'Pick a date/time', variant: 'destructive' }); return; }
      if (new Date(scheduledIso).getTime() < Date.now() + 60_000) {
        toast({ title: 'Pick a future time', description: 'Schedule at least one minute from now.', variant: 'destructive' });
        return;
      }
    }
    if (scheduleMode === 'queue' && !selectedQueue) {
      toast({ title: 'Choose a queue', variant: 'destructive' });
      return;
    }

    setPublishing(true);
    const succeeded: string[] = [];
    const failures: string[] = [];
    try {
      // Queue mode: one slot shared by all selected accounts
      let slotIso: string | null = null;
      let nextPos = 1;
      if (scheduleMode === 'queue') {
        const [qRes, itemsRes] = await Promise.all([
          supabase.from('post_queues').select('schedule_times').eq('id', selectedQueue).single(),
          supabase.from('post_queue_items').select('position, scheduled_for').eq('queue_id', selectedQueue).neq('status', 'cancelled'),
        ]);
        if (qRes.error || itemsRes.error) {
          toast({ title: 'Could not read queue', description: (qRes.error ?? itemsRes.error)!.message, variant: 'destructive' });
          return;
        }
        const taken = (itemsRes.data ?? []).map((i: any) => i.scheduled_for).filter(Boolean) as string[];
        nextPos = Math.max(0, ...(itemsRes.data ?? []).map((i: any) => i.position ?? 0)) + 1;
        const slot = nextFreeSlot((qRes.data?.schedule_times ?? []) as any, taken);
        if (!slot) {
          toast({ title: 'No free slot', description: 'This queue has no schedule times. Add times on the Queue page.', variant: 'destructive' });
          return;
        }
        slotIso = slot.toISOString();
      }

      for (const acct of targets) {
        const label = PLATFORM_PUBLISH_CONFIG[acct.platform]?.label ?? acct.platform;
        const cap = useCustomCaptions ? (platformCaptions[acct.platform] ?? content) : content;
        const finalContent = buildFinalContent(cap);
        const finalLink = linkUrl ? buildUtmUrl(linkUrl) : '';
        const status = scheduleMode === 'now' ? 'publishing' : scheduleMode === 'draft' ? 'draft' : 'scheduled';
        const scheduled_at = scheduleMode === 'schedule' ? scheduledIso : scheduleMode === 'queue' ? slotIso : null;

        const { data: row, error: insErr } = await supabase.from('publishing_posts').insert({
          user_id: user.id,
          workspace_id: workspace?.id,
          social_account_id: acct.id,
          platform: acct.platform,
          content: finalContent,
          title: finalContent.slice(0, 80),
          status,
          scheduled_at,
          media_urls: mediaUrls,
          link_url: finalLink,
        }).select('id').single();
        if (insErr || !row) {
          failures.push(`${label}: ${insErr?.message ?? 'could not save post'}`);
          continue;
        }

        if (scheduleMode === 'now') {
          const res = await publishPost(row.id);
          if (!res.success) { failures.push(`${label}: ${res.error ?? 'publish failed'} (see Failed Posts)`); continue; }
        } else if (scheduleMode === 'queue') {
          const { error: linkErr } = await supabase.from('post_queue_items').insert({
            queue_id: selectedQueue,
            workspace_id: workspace?.id,
            post_id: row.id,
            content: finalContent,
            platform: acct.platform,
            position: nextPos++,
            scheduled_for: slotIso,
            status: 'queued',
          });
          if (linkErr) { failures.push(`${label}: scheduled but not linked to queue (${linkErr.message})`); continue; }
        }
        succeeded.push(acct.id);
      }
    } catch (err: any) {
      failures.push(err?.message ?? 'Unexpected error');
    } finally {
      setPublishing(false);
    }

    if (succeeded.length > 0) {
      const when = scheduleMode === 'schedule' ? `Scheduled for ${new Date(scheduledAt).toLocaleString('en-IN')}`
        : scheduleMode === 'queue' ? 'Added to queue'
        : scheduleMode === 'draft' ? 'Saved as draft' : 'Published';
      toast({ title: `${when} (${succeeded.length} account${succeeded.length !== 1 ? 's' : ''})` });
    }
    if (failures.length > 0) {
      toast({ title: `${failures.length} failed`, description: failures.join('; '), variant: 'destructive' });
      setSelectedAccounts((prev) => prev.filter((id) => !succeeded.includes(id)));
    } else if (succeeded.length > 0) {
      setContent('');
      setPlatformCaptions({});
      setSelectedAccounts([]);
      setMediaUrls([]);
      setHashtags('');
      setLinkUrl('');
      setScheduledAt('');
    }
  };

  const activePlatforms = Array.from(new Set(selectedAccounts.map((id) => accounts.find((a) => a.id === id)?.platform).filter(Boolean) as string[]));
  const primaryPlatform = activePlatforms[0] ?? previewPlatform;
  const charLimit = CHAR_LIMITS[primaryPlatform] ?? 3000;
  const charCount = content.length;
  const overLimit = charCount > charLimit;
  const anyOverLimit = activePlatforms.some((p) => (useCustomCaptions ? (platformCaptions[p] ?? content) : content).length > (CHAR_LIMITS[p] ?? 3000));


  const problems = mediaProblems(activePlatforms, mediaItems, captionByPlatform);
  const mediaBlocked = scheduleMode !== 'draft' && Object.values(problems).some((v) => v.blocking.length > 0);

  const previewAccount = accounts.find((a) => a.platform === previewPlatform);

  return (
    <div className="p-6 lg:p-8 max-w-7xl animate-fade-in">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Compose Post</h1>
          <p className="text-xs text-gray-500 mt-0.5">Create and schedule content across all platforms</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="h-9 border-gray-200" onClick={() => setShowTemplates(true)}>
            <Layers className="w-4 h-4 mr-1.5" />Templates
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* ── Left: Editor ── */}
        <div className="lg:col-span-2 space-y-5">
          {/* Account selector */}
          <Card className="border-gray-100 shadow-none">
            <CardHeader className="px-4 py-3 border-b border-gray-50">
              <CardTitle className="text-xs font-semibold text-gray-700 uppercase tracking-wide">Select Accounts</CardTitle>
            </CardHeader>
            <CardContent className="p-4">
              {accounts.length === 0 ? (
                <div className="text-center py-4">
                  <p className="text-sm text-gray-400 mb-2">No connected accounts</p>
                  <Button variant="link" size="sm" className="text-blue-600" asChild>
                    <Link href="/dashboard/accounts">Connect social accounts</Link>
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {accounts.map((acct) => {
                    const meta = PLATFORM_PUBLISH_CONFIG[acct.platform];
                    const selected = selectedAccounts.includes(acct.id);
                    const unhealthy = !!acct.connection_status && acct.connection_status !== 'connected';
                    return (
                      <button key={acct.id} disabled={unhealthy} title={unhealthy ? `Account ${acct.connection_status}. Reconnect on the Accounts page.` : undefined}
                        onClick={() => { toggleAccount(acct.id); setPreviewPlatform(acct.platform); }}
                        className={`${unhealthy ? 'opacity-50 cursor-not-allowed ' : ''}flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-medium transition-all ${selected ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600 hover:border-gray-300'}`}>
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: meta?.color ?? '#6b7280' }} />
                        {acct.account_display_name || acct.account_username}
                        <span className="text-[10px] text-gray-400">·{meta?.label?.split(' ')[0]}</span>
                        {unhealthy && <span className="text-[10px] text-red-500">{acct.connection_status}</span>}
                        {selected && <CheckCircle className="w-3 h-3 text-blue-600" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Content tabs */}
          <Card className="border-gray-100 shadow-none">
            <div className="flex gap-1 border-b border-gray-50 px-4 pt-3">
              {[
                { id: 'content', label: 'Content', icon: AlignLeft },
                { id: 'media',   label: 'Media',   icon: ImageIcon },
                { id: 'options', label: 'Options', icon: Globe },
              ].map((tab) => (
                <button key={tab.id} onClick={() => setActiveSection(tab.id as any)}
                  className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium border-b-2 transition-colors ${activeSection === tab.id ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
                  <tab.icon className="w-3.5 h-3.5" />{tab.label}
                </button>
              ))}
            </div>
            <CardContent className="p-4 space-y-4">
              {activeSection === 'content' && (
                <>
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-xs font-semibold text-gray-700">Content *</label>
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-medium ${overLimit ? 'text-red-500' : 'text-gray-400'}`}>
                          {charCount}/{charLimit}
                        </span>
                      </div>
                    </div>
                    <Textarea ref={textareaRef} value={content} onChange={(e) => setContent(e.target.value)}
                      placeholder="Write your post content here… Use #hashtags, @mentions, or insert a template."
                      className={`min-h-[160px] text-sm resize-none border-gray-200 focus:ring-blue-500 ${overLimit ? 'border-red-300' : ''}`} />
                  </div>

                  {/* Per-platform captions */}
                  {activePlatforms.length > 1 && (
                    <div>
                      <button onClick={() => setUseCustomCaptions(!useCustomCaptions)}
                        className="flex items-center gap-2 text-xs text-blue-600 font-medium hover:underline">
                        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${useCustomCaptions ? 'rotate-180' : ''}`} />
                        {useCustomCaptions ? 'Using platform-specific captions' : 'Add platform-specific captions'}
                      </button>
                      {useCustomCaptions && (
                        <div className="mt-3 space-y-3">
                          {activePlatforms.map((p) => (
                            <div key={p}>
                              <label className="text-xs font-medium text-gray-600 mb-1 flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: PLATFORM_PUBLISH_CONFIG[p]?.color }} />
                                {PLATFORM_PUBLISH_CONFIG[p]?.label}
                                <span className="text-gray-400">({(platformCaptions[p] ?? content).length}/{CHAR_LIMITS[p] ?? 3000})</span>
                              </label>
                              <Textarea value={platformCaptions[p] ?? content}
                                onChange={(e) => setPlatformCaptions((prev) => ({ ...prev, [p]: e.target.value }))}
                                className="min-h-[80px] text-xs resize-none border-gray-200" placeholder={`Caption for ${PLATFORM_PUBLISH_CONFIG[p]?.label}…`} />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Hashtags */}
                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-1.5 flex items-center gap-1.5">
                      <Hash className="w-3.5 h-3.5 text-gray-400" />Hashtags
                    </label>
                    <Input value={hashtags} onChange={(e) => setHashtags(e.target.value)}
                      placeholder="#marketing #socialmedia #content" className="h-9 text-sm border-gray-200" />
                  </div>

                </>
              )}

              {activeSection === 'media' && (
                <div className="space-y-4">
                  <div>
                    <input ref={fileInputRef} type="file" multiple accept={ACCEPTED_MEDIA} className="hidden" aria-label="Upload media files"
                      onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; handleUpload(files); }} />
                    <div className="flex flex-wrap gap-2">
                      {canDo('upload_media') && (
                        <Button size="sm" className="h-9 bg-blue-600 hover:bg-blue-700 text-white text-xs" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                          {uploading ? <RefreshCw className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Upload className="w-3.5 h-3.5 mr-1.5" />}
                          {uploading ? `Uploading… ${uploadPercent}%` : 'Upload files'}
                        </Button>
                      )}
                      <Button size="sm" variant="outline" className="h-9 border-gray-200 text-xs" onClick={openLibrary}>
                        <ImageIcon className="w-3.5 h-3.5 mr-1.5" />Choose from library
                      </Button>
                    </div>
                    <p className="text-[11px] text-gray-500 mt-2">JPEG, PNG, WebP, GIF, MP4 or MOV, up to 1 GB each. Uploads are also saved to your library.</p>
                  </div>
                  {mediaErrors.length > 0 && (
                    <ul role="alert" className="p-3 bg-red-50 rounded-lg text-xs text-red-700 space-y-1 break-words">
                      {mediaErrors.map((msg, i) => <li key={i}>{msg}</li>)}
                    </ul>
                  )}
                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-2 block">Or paste a media URL</label>
                    <div className="flex gap-2">
                      <Input value={newMediaUrl} onChange={(e) => setNewMediaUrl(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && addMediaUrl()}
                        placeholder="https://example.com/image.jpg" className="h-9 text-sm border-gray-200 flex-1" />
                      <Button size="sm" variant="outline" className="h-9 border-gray-200" onClick={addMediaUrl}>
                        <Plus className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                  {mediaUrls.length > 0 && (
                    <div className="grid grid-cols-3 gap-2">
                      {mediaUrls.map((url, i) => (
                        <div key={i} className="relative group aspect-square rounded-xl overflow-hidden bg-gray-100">
                          {isVideoUrl(url) ? (
                            <video src={url} muted preload="metadata" className="w-full h-full object-cover" />
                          ) : (
                            <img src={url} alt="" className="w-full h-full object-cover" />
                          )}
                          <button aria-label="Remove media" onClick={() => setMediaUrls((prev) => prev.filter((_, j) => j !== i))}
                            className="absolute top-1 right-1 w-5 h-5 bg-red-500 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity">
                            <X className="w-3 h-3 text-white" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeSection === 'options' && (
                <div className="space-y-4">
                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-1.5 flex items-center gap-1.5">
                      <LinkIcon className="w-3.5 h-3.5 text-gray-400" />Link URL
                    </label>
                    <Input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)}
                      placeholder="https://yourwebsite.com/landing-page" className="h-9 text-sm border-gray-200" />
                  </div>
                  <div className="p-3 bg-gray-50 rounded-xl space-y-3">
                    <p className="text-xs font-semibold text-gray-700">UTM Parameters</p>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-gray-500 block mb-1">utm_source</label>
                        <Input value={utmSource} onChange={(e) => setUtmSource(e.target.value)}
                          placeholder="instagram" className="h-8 text-xs border-gray-200" />
                      </div>
                      <div>
                        <label className="text-[10px] text-gray-500 block mb-1">utm_medium</label>
                        <Input value={utmMedium} onChange={(e) => setUtmMedium(e.target.value)}
                          placeholder="social" className="h-8 text-xs border-gray-200" />
                      </div>
                    </div>
                    {linkUrl && utmSource && (
                      <p className="text-[10px] text-gray-400 break-all">{buildUtmUrl(linkUrl)}</p>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Schedule mode */}
          <Card className="border-gray-100 shadow-none">
            <CardHeader className="px-4 py-3 border-b border-gray-50">
              <CardTitle className="text-xs font-semibold text-gray-700 uppercase tracking-wide">Publishing</CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-4">
              <div className="grid grid-cols-4 gap-2">
                {[
                  { id: 'now',      label: 'Publish Now', icon: Zap },
                  { id: 'schedule', label: 'Schedule',    icon: Calendar },
                  { id: 'queue',    label: 'Add to Queue', icon: AlignLeft },
                  { id: 'draft',    label: 'Save Draft',  icon: Save },
                ].map((m) => (
                  <button key={m.id} onClick={() => setScheduleMode(m.id as any)}
                    className={`flex flex-col items-center gap-1.5 p-3 rounded-xl border text-xs font-medium transition-all ${scheduleMode === m.id ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600 hover:border-gray-300'}`}>
                    <m.icon className={`w-4 h-4 ${scheduleMode === m.id ? 'text-blue-600' : 'text-gray-400'}`} />
                    {m.label}
                  </button>
                ))}
              </div>

              {scheduleMode === 'schedule' && (
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Date & Time</label>
                    <input type="datetime-local" value={scheduledAt} min={toLocalInputValue(new Date())} onChange={(e) => setScheduledAt(e.target.value)}
                      className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                  </div>
                  {user && (
                    <div className="rounded-xl bg-gray-900 p-1">
                      <PostingTimes
                        userId={user.id}
                        workspaceId={workspace?.id}
                        platform={primaryPlatform ?? 'general'}
                        platformLabel={PLATFORM_PUBLISH_CONFIG[primaryPlatform]?.label ?? primaryPlatform ?? ''}
                      />
                    </div>
                  )}
                </div>
              )}

              {scheduleMode === 'queue' && (
                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Select Queue</label>
                  {queues.length === 0 ? (
                    <div className="flex items-center gap-2 p-3 bg-amber-50 rounded-lg text-xs text-amber-700">
                      <AlertCircle className="w-4 h-4" />
                      No queues yet. <Link href="/dashboard/publish/queue" className="font-semibold underline">Create a queue</Link>
                    </div>
                  ) : (
                    <Select value={selectedQueue} onValueChange={setSelectedQueue}>
                      <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue placeholder="Choose a queue…" /></SelectTrigger>
                      <SelectContent>{queues.map((q) => <SelectItem key={q.id} value={q.id}>{q.name}</SelectItem>)}</SelectContent>
                    </Select>
                  )}
                </div>
              )}

              {Object.entries(problems).map(([p, v]) => (
                <div key={p} role="alert" className="space-y-1">
                  {v.blocking.map((m, i) => (
                    <div key={`b${i}`} className="flex items-start gap-2 p-3 bg-red-50 rounded-lg text-xs text-red-700">
                      <AlertCircle className="w-4 h-4 flex-shrink-0" /><span>{PLATFORM_PUBLISH_CONFIG[p]?.label ?? p}: {m}</span>
                    </div>
                  ))}
                  {v.warnings.map((m, i) => (
                    <div key={`w${i}`} className="flex items-start gap-2 p-3 bg-amber-50 rounded-lg text-xs text-amber-700">
                      <AlertCircle className="w-4 h-4 flex-shrink-0" /><span>{PLATFORM_PUBLISH_CONFIG[p]?.label ?? p}: {m}</span>
                    </div>
                  ))}
                </div>
              ))}

              {/* Publish button */}
              <Button
                className="w-full h-11 bg-blue-600 hover:bg-blue-700 text-white font-semibold"
                onClick={handlePublish}
                disabled={publishing || uploading || selectedAccounts.length === 0 || !content.trim() || overLimit || anyOverLimit || mediaBlocked || (scheduleMode === 'queue' && !selectedQueue)}>
                {publishing ? (
                  <><RefreshCw className="w-4 h-4 mr-2 animate-spin" />Publishing…</>
                ) : scheduleMode === 'now' ? (
                  <><Send className="w-4 h-4 mr-2" />Publish to {selectedAccounts.length || '…'} Account{selectedAccounts.length !== 1 ? 's' : ''}</>
                ) : scheduleMode === 'schedule' ? (
                  <><Calendar className="w-4 h-4 mr-2" />Schedule Post</>
                ) : scheduleMode === 'queue' ? (
                  <><AlignLeft className="w-4 h-4 mr-2" />Add to Queue</>
                ) : (
                  <><Save className="w-4 h-4 mr-2" />Save as Draft</>
                )}
              </Button>
            </CardContent>
          </Card>
        </div>

        {/* ── Right: Preview ── */}
        <div className="space-y-4">
          <Card className="border-gray-100 shadow-none">
            <CardHeader className="px-4 py-3 border-b border-gray-50">
              <div className="flex items-center justify-between">
                <CardTitle className="text-xs font-semibold text-gray-700 uppercase tracking-wide">Preview</CardTitle>
                <div className="flex gap-1">
                  {(activePlatforms.length > 0 ? activePlatforms : ['instagram', 'twitter', 'linkedin'].slice(0, 3)).map((p) => (
                    <button key={p} onClick={() => setPreviewPlatform(p)}
                      className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${previewPlatform === p ? 'border-blue-500 scale-110' : 'border-gray-200'}`}
                      style={{ backgroundColor: PLATFORM_PUBLISH_CONFIG[p]?.color ?? '#6b7280' }}>
                      <span className="text-[8px] font-bold text-white">{p[0].toUpperCase()}</span>
                    </button>
                  ))}
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-3">
              <PlatformPreview
                platform={previewPlatform}
                content={useCustomCaptions ? (platformCaptions[previewPlatform] ?? content) : content}
                mediaUrls={mediaUrls}
                accountName={previewAccount?.account_display_name ?? previewAccount?.account_username ?? 'Your Account'}
              />
            </CardContent>
          </Card>

          {/* Platform validation */}
          {activePlatforms.length > 0 && (
            <Card className="border-gray-100 shadow-none">
              <CardHeader className="px-4 py-3 border-b border-gray-50">
                <CardTitle className="text-xs font-semibold text-gray-700 uppercase tracking-wide">Platform Validation</CardTitle>
              </CardHeader>
              <CardContent className="p-3 space-y-2">
                {activePlatforms.map((p) => {
                  const cap = useCustomCaptions ? (platformCaptions[p] ?? content) : content;
                  const limit = CHAR_LIMITS[p] ?? 3000;
                  const over = cap.length > limit;
                  const pct = Math.min((cap.length / limit) * 100, 100);
                  return (
                    <div key={p} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-xs text-gray-600">
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: PLATFORM_PUBLISH_CONFIG[p]?.color }} />
                          {PLATFORM_PUBLISH_CONFIG[p]?.label}
                        </span>
                        <span className={`text-xs font-medium ${over ? 'text-red-500' : 'text-gray-400'}`}>
                          {cap.length}/{limit}
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-gray-100 rounded-full">
                        <div className={`h-full rounded-full transition-all ${over ? 'bg-red-400' : pct > 80 ? 'bg-amber-400' : 'bg-green-400'}`}
                          style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* Media library picker */}
      <Dialog open={showLibrary} onOpenChange={setShowLibrary}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>Choose from library</DialogTitle></DialogHeader>
          {libraryLoading ? (
            <p className="text-sm text-gray-500 text-center py-8">Loading…</p>
          ) : libraryError ? (
            <p role="alert" className="text-sm text-red-600 text-center py-8">{libraryError}</p>
          ) : library.length === 0 ? (
            <p className="text-sm text-gray-500 text-center py-8">No images or videos in this workspace yet.</p>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-96 overflow-y-auto p-1">
              {library.map((item) => {
                const picked = mediaUrls.includes(item.file_url);
                return (
                  <button key={item.id} onClick={() => toggleLibraryItem(item)} aria-pressed={picked} title={item.name}
                    className={`relative rounded-xl overflow-hidden border-2 text-left ${picked ? 'border-blue-500' : 'border-gray-100 hover:border-gray-300'}`}>
                    <div className="aspect-square bg-gray-100">
                      {item.file_type === 'video' ? (
                        <video src={item.file_url} muted preload="metadata" className="w-full h-full object-cover" />
                      ) : (
                        <img src={item.file_url} alt="" loading="lazy" className="w-full h-full object-cover" />
                      )}
                    </div>
                    <p className="text-[11px] text-gray-600 truncate px-2 py-1">{item.name}</p>
                    {picked && <CheckCircle className="absolute top-1 right-1 w-5 h-5 text-blue-600 bg-white rounded-full" />}
                  </button>
                );
              })}
            </div>
          )}
          <Button className="h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={() => setShowLibrary(false)}>Done</Button>
        </DialogContent>
      </Dialog>

      {/* Templates drawer */}
      <Dialog open={showTemplates} onOpenChange={setShowTemplates}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Layers className="w-4 h-4 text-blue-600" />Post Templates</DialogTitle></DialogHeader>
          {templates.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-sm text-gray-400 mb-2">No templates yet</p>
              <Button size="sm" variant="outline" asChild><Link href="/dashboard/publish/templates">Create Templates</Link></Button>
            </div>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {templates.map((tmpl) => (
                <div key={tmpl.id} className="flex items-start gap-3 p-3 border border-gray-100 rounded-xl hover:border-blue-100 hover:bg-blue-50 transition-all">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-900">{tmpl.name}</p>
                    <p className="text-xs text-gray-500 truncate mt-0.5">{tmpl.content.slice(0, 80)}</p>
                    <div className="flex gap-1 mt-1">
                      <Badge className="text-[10px] bg-gray-100 text-gray-600 border-0 capitalize">{tmpl.template_type}</Badge>
                      {tmpl.platforms.slice(0, 2).map((p) => (
                        <Badge key={p} className="text-[10px] bg-gray-100 text-gray-600 border-0 capitalize">{p}</Badge>
                      ))}
                    </div>
                  </div>
                  <Button size="sm" variant="outline" className="h-8 border-blue-200 text-blue-700 hover:bg-blue-50 flex-shrink-0" onClick={() => insertTemplate(tmpl)}>
                    Use
                  </Button>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
