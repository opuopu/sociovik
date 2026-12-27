'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORM_META, publishPost } from '@/lib/social';
import { listAllWorkspaceAccounts, submitPostsForApproval } from '@/lib/team-access';
import {
  approvalNotice, editResetsApproval, isOwnEditable, planRows, EDITABLE_STATUSES, rowScheduledAt, rowStatus, submitLabel, usesApproval, RESET_NOTICE,
  type PickerAccount,
} from '@/lib/compose-plan';
import {
  PLATFORM_PUBLISH_CONFIG, MEDIA_REQUIRED_PLATFORMS,
  toLocalInputValue, localInputToUtcIso, buildPostText, captionFor, textUsage, textWarning, partialResult,
  type SocialAccount, type PostTemplate,
} from '@/lib/publish';
import { ACCEPTED_MEDIA, isVideoUrl, mediaProblems, type PlatformProblems, type PostMedia } from '@/lib/media-checks';
import { PostingTimes } from '@/components/ai/posting-times';
import { uploadMedia, type UploadedMedia } from '@/lib/media-upload';
import { watermarkFiles, watermarkReady, type WatermarkSettings } from '@/lib/image-canvas';
import { getWatermark } from '@/lib/watermark';
import { ExternalMediaMenu } from '@/components/publish/external-media/external-media-menu';
import { ImageEditorDialog, type EditorSource } from '@/components/media/image-editor-dialog';
import { BSKY_MAX_GRAPHEMES, blueskyCardLink, blueskyMediaProblems, graphemeCount } from '@/components/publish/bluesky-compose';
import { Switch } from '@/components/ui/switch';
import {
  FIRST_COMMENT_MAX, FIRST_COMMENT_NETWORKS, ALT_TEXT_MAX, appendSaved, altMapFrom, buildAltTexts, buildRecurrence, checkFirstComment,
  cleanFirstComment, cleanThumbnail, repeatInputFrom, thumbnailProblem,
  type RepeatEnd, type RepeatFreq, type Recurrence,
} from '@/lib/post-options';
import { ShortLinkOption, findLinks, overrideToSave } from '@/components/publish/short-link-option';
import { getShortLinkSettings } from '@/lib/short-links-data';
import { SavedCaptions } from '@/components/publish/saved-captions';
import { FieldPicker, MentionPicker, TagPicker } from '@/components/publish/setup-pickers';
import { setPostTags, tagIdsOfPost } from '@/lib/setup-data';
import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { ToastAction } from '@/components/ui/toast';
import { isLockedPublishMessage, LOCKED_TITLE } from '@/lib/pricing';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { Skeleton } from '@/components/ux/skeleton';
import { PlatformIcon } from '@/components/marketing/platforms';
import { Collapse } from '@/components/ux/collapse';
import { AccountsPanel, type PanelAccount } from '@/components/publish/accounts-panel';
import { PostCommentsPanel } from '@/components/publish/post-comments';
import { markPostsQueued, nextQueueSlots } from '@/lib/queue-templates';
import { hasPrefill, modeOfKind, NO_SLOT_TEXT, parsePrefill, slotLabel, tabIsCustom, tabText, type SlotResult, type SubmitKind } from '@/lib/compose-queue';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { EmojiPicker, insertAtCursor } from '@/components/publish/emoji-picker';
import { autosaveKey, clearSnapshot, composerInstanceKey, loadSnapshot, saveSnapshot, type ComposeSnapshot } from '@/components/publish/compose-autosave';
import { useNeedsApproval } from '@/components/publish/use-approval';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { MotionList } from '@/components/ux/motion-list';
import { SlidingIndicator } from '@/components/ux/sliding-indicator';
import { NetworkOptionsPanel } from '@/components/publish/network-options';
import { ComposeAiDialog } from '@/components/publish/compose-ai-dialog';
import { EMPTY_NETWORK_OPTIONS, networkOptionProblems, networkOptionsFrom, withNetworkMeta, type NetworkOptions } from '@/lib/network-options';
import { useLocalisation } from '@/lib/use-localisation';
import { duplicateRow } from '@/lib/post-tools';
import { formatStamp } from '@/lib/localisation';
import { canManageSetup } from '@/lib/setup-rules';
import {
  Send, ChevronDown, Image as ImageIcon, Link as LinkIcon,
  Hash, Layers, Zap, Check, CheckCircle, Heart, MessageCircle, Share2, Repeat2, ThumbsUp,
  Plus, X, Calendar, AlignLeft,
  AlertCircle, Save, Upload, FileUp, Sparkles, Rss, FileText, Eye, MessageSquare, Users, Send as SendIcon, Pencil,
} from 'lucide-react';
import Link from 'next/link';

const FALLBACK_COLOR = 'hsl(var(--muted-foreground))';
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';
const mediaBucketBase = () => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/post-media/`;

// Name and colour of every network. Ones the publish table does not list (Bluesky) come from the accounts table.
const NETWORKS: Record<string, { label: string; color: string }> = {
  ...Object.fromEntries(Object.entries(PLATFORM_META).map(([k, v]) => [k, { label: v.label, color: v.color }])),
  ...PLATFORM_PUBLISH_CONFIG,
};

/** The file name at the end of a link. */
function fileNameOf(url: string, fallback: string): string {
  const last = url.split(/[?#]/)[0].split('/').pop() ?? '';
  try { return decodeURIComponent(last) || fallback; } catch { return last || fallback; }
}

/** Length of the text on one network. Bluesky counts what a reader sees, so one emoji is one character. */
function usageOf(platform: string, text: string, hasMedia = false) {
  if (platform !== 'bluesky') return textUsage(platform, text, hasMedia);
  const length = graphemeCount(text);
  return { length, limit: BSKY_MAX_GRAPHEMES, over: length > BSKY_MAX_GRAPHEMES };
}

/** Media problems of every chosen network, with the Bluesky rules added. */
function allMediaProblems(platforms: string[], media: PostMedia[], captions: Record<string, string>): Record<string, PlatformProblems> {
  const out = mediaProblems(platforms, media, captions);
  if (platforms.includes('bluesky') && media.length > 0) {
    const b = blueskyMediaProblems(media.map((m) => ({ video: isVideoUrl(m.url), sizeBytes: m.sizeBytes })));
    const blocking = [...(out.bluesky?.blocking ?? []), ...b.blocking];
    const warnings = [...(out.bluesky?.warnings ?? []), ...b.warnings];
    if (blocking.length > 0 || warnings.length > 0) out.bluesky = { blocking, warnings };
  }
  return out;
}

// ── Platform-specific mock preview ────────────────────────────────────────────
function PlatformPreview({ platform, content, mediaUrls, accountName, linkUrl }: {
  platform: string; content: string; mediaUrls: string[]; accountName: string; linkUrl: string;
}) {
  const meta = NETWORKS[platform];
  const card = platform === 'bluesky' ? blueskyCardLink(content, linkUrl, mediaUrls.length) : null;
  const usage = usageOf(platform, content, mediaUrls.length > 0);

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      {/* Mock header */}
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
          style={{ backgroundColor: meta?.color ?? FALLBACK_COLOR }}>
          {accountName?.[0]?.toUpperCase() ?? 'A'}
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">{accountName || 'Your Account'}</p>
          <p className="text-xs text-muted-foreground">{meta?.label ?? platform} · Now</p>
        </div>
      </div>
      {/* Content */}
      <div className="px-4 pb-4">
        {mediaUrls.length > 0 ? (
          <div className="mb-3 flex aspect-square items-center justify-center overflow-hidden rounded-lg bg-muted">
            {isVideoUrl(mediaUrls[0]) ? (
              <video key={mediaUrls[0]} src={mediaUrls[0]} muted controls preload="metadata" className="w-full h-full object-cover" />
            ) : (
              <img key={mediaUrls[0]} src={mediaUrls[0]} alt="" className="w-full h-full object-cover" onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }} />
            )}
          </div>
        ) : (
          platform === 'twitter' || platform === 'threads' || platform === 'bluesky' ? null : (
            <div className="mb-3 flex aspect-video items-center justify-center rounded-lg bg-muted">
              <ImageIcon className="h-8 w-8 text-muted-foreground/40" aria-hidden="true" />
            </div>
          )
        )}
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">
          {content ? (platform === 'twitter' ? content.slice(0, usage.limit) : content) : (
            <span className="text-muted-foreground">Start typing to see preview…</span>
          )}
        </p>
        {card && (
          <div className="mt-3 overflow-hidden rounded-lg border border-border">
            <div className="flex aspect-[1.91/1] items-center justify-center bg-muted">
              <LinkIcon className="h-8 w-8 text-muted-foreground/40" aria-hidden="true" />
            </div>
            <div className="space-y-1 p-3">
              <p className="truncate text-sm font-semibold text-foreground">{card.host}</p>
              <p className="break-all text-xs text-muted-foreground">{card.url}</p>
              <p className="text-xs text-muted-foreground">Link card. The title and picture of the page are added when the post is sent.</p>
            </div>
          </div>
        )}
      </div>
      {/* Actions */}
      {platform === 'twitter' && (
        <div className="flex gap-6 border-t border-border/70 px-4 py-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5"><Heart className="h-4 w-4" aria-hidden="true" /> 0</span>
          <span className="flex items-center gap-1.5"><MessageCircle className="h-4 w-4" aria-hidden="true" /> 0</span>
          <span className="flex items-center gap-1.5"><Share2 className="h-4 w-4" aria-hidden="true" /> 0</span>
        </div>
      )}
      {platform === 'instagram' && (
        <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-border/70 px-4 py-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5"><Heart className="h-4 w-4" aria-hidden="true" /> Like</span>
          <span className="flex items-center gap-1.5"><MessageCircle className="h-4 w-4" aria-hidden="true" /> Comment</span>
          <span className="flex items-center gap-1.5"><Share2 className="h-4 w-4" aria-hidden="true" /> Share</span>
        </div>
      )}
      {platform === 'linkedin' && (
        <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-border/70 px-4 py-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5"><ThumbsUp className="h-4 w-4" aria-hidden="true" /> Like</span>
          <span className="flex items-center gap-1.5"><MessageCircle className="h-4 w-4" aria-hidden="true" /> Comment</span>
          <span className="flex items-center gap-1.5"><Repeat2 className="h-4 w-4" aria-hidden="true" /> Repost</span>
        </div>
      )}
      {(platform === 'twitter' || platform === 'bluesky') && content && (
        <div className="px-4 pb-3 text-xs">
          <span className={usage.over ? 'font-semibold text-destructive' : 'text-muted-foreground'}>
            {usage.limit - usage.length} characters remaining
          </span>
        </div>
      )}
    </div>
  );
}

// ── Layout pieces ─────────────────────────────────────────────────────────────
function Panel({ title, aside, step, done, children }: {
  title: string; aside?: React.ReactNode; step?: number; done?: boolean; children: React.ReactNode;
}) {
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 pt-5 sm:px-6">
        <div className="flex min-h-10 min-w-0 items-center gap-3">
          {step && (
            <span aria-hidden="true" className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold transition-colors ${done ? 'bg-success-soft text-success' : 'bg-accent text-accent-foreground'}`}>
              {done ? <Check className="h-4 w-4 animate-pop" /> : step}
            </span>
          )}
          <h2 className="text-lg font-semibold leading-snug text-foreground">{title}</h2>
        </div>
        {aside}
      </div>
      <div className="px-5 pb-5 pt-3 sm:px-6 sm:pb-6">{children}</div>
    </Card>
  );
}

/** Opens a group of options that most posts do not need. */
function MoreToggle({ open, onClick, controls, children }: {
  open: boolean; onClick: () => void; controls: string; children: React.ReactNode;
}) {
  return (
    <Button variant="ghost" className="-ml-3 px-3 text-primary" aria-expanded={open} aria-controls={controls} onClick={onClick}>
      <ChevronDown className={`mr-2 h-4 w-4 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      {children}
    </Button>
  );
}

function Notice({ tone, children }: { tone: 'destructive' | 'warning'; children: React.ReactNode }) {
  return (
    <div className={`flex items-start gap-2.5 rounded-lg p-3 text-sm ${tone === 'destructive' ? 'bg-destructive-soft text-destructive' : 'bg-warning-soft text-warning'}`}>
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 break-words">{children}</div>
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
// Mounted again for every user and workspace, so text typed in one workspace can never be saved
// under another one, and a Restore bar of one workspace is gone when the workspace changes.
export default function ComposePage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  return <Composer key={composerInstanceKey(user?.id, workspace?.id)} />;
}

function Composer() {
  const { user } = useAuth();
  const { workspace, role, canDo, isOwner, loading: workspaceLoading } = useWorkspace();
  const { toast } = useToast();
  const loc = useLocalisation();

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
  const [panelAccounts, setPanelAccounts] = useState<PanelAccount[]>([]);
  const [rightTab, setRightTab] = useState<'preview' | 'comments' | 'accounts'>('accounts');
  const [captionTab, setCaptionTab] = useState('original');
  const [queueSlots, setQueueSlots] = useState<Record<string, SlotResult>>({});
  const [queueLoading, setQueueLoading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [previewPlatform, setPreviewPlatform] = useState('instagram');
  const [showTemplates, setShowTemplates] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  const [showMediaUrl, setShowMediaUrl] = useState(false);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const [editingPost, setEditingPost] = useState<{ id: string; accountId: string | null; approval_status: string | null } | null>(null);
  const approval = useNeedsApproval();

  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [mediaErrors, setMediaErrors] = useState<string[]>([]);
  const [mediaSizes, setMediaSizes] = useState<Record<string, number>>({});
  const [showLibrary, setShowLibrary] = useState(false);
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryError, setLibraryError] = useState('');
  const [mark, setMark] = useState<WatermarkSettings | null>(null);
  const [applyMark, setApplyMark] = useState(false);
  const [editing, setEditing] = useState<{ index: number; source: EditorSource } | null>(null);
  useEffect(() => {
    if (!workspace) return;
    let stale = false;
    getWatermark(workspace.id)
      .then((w) => { if (!stale) { setMark(w); setApplyMark(!!w?.apply_by_default && watermarkReady(w)); } })
      .catch(() => { if (!stale) setMark(null); });
    return () => { stale = true; };
  }, [workspace]);

  // Post options
  const [repeatFreq, setRepeatFreq] = useState<RepeatFreq>('none');
  const [repeatInterval, setRepeatInterval] = useState('1');
  const [repeatEnd, setRepeatEnd] = useState<RepeatEnd>('never');
  const [repeatUntil, setRepeatUntil] = useState('');
  const [repeatCount, setRepeatCount] = useState('5');
  const [firstComment, setFirstComment] = useState('');
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [altTexts, setAltTexts] = useState<Record<string, string>>({});
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [thumbUploading, setThumbUploading] = useState(false);
  const [thumbError, setThumbError] = useState('');
  const [netOpts, setNetOpts] = useState<NetworkOptions>(EMPTY_NETWORK_OPTIONS);

  const [shortenDefault, setShortenDefault] = useState(false);
  const [shortenChoice, setShortenChoice] = useState<boolean | null>(null);
  const [postMeta, setPostMeta] = useState<Record<string, unknown>>({});
  useEffect(() => {
    if (!workspace) return;
    let stale = false;
    getShortLinkSettings(workspace.id).then((r) => { if (!stale && r.data) setShortenDefault(r.data.auto_shorten); });
    return () => { stale = true; };
  }, [workspace]);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const thumbInputRef = useRef<HTMLInputElement>(null);

  // Only accounts the user may post to: shared ones and their own private ones. A failed load
  // shows an error with Retry. It never falls back to another way of reading accounts.
  const loadAccounts = useCallback(async () => {
    if (!workspace) return;
    setAccountsError(null);
    const res = await listAllWorkspaceAccounts(workspace.id);
    if (res.error) {
      setAccounts([]);
      setAccountsError(res.error);
      setDataLoaded(true);
      return;
    }
    const selectable: SocialAccount[] = res.accounts
      .filter((a) => a.can_post && a.is_active !== false && a.platform !== 'whatsapp')
      .map((a) => ({
        id: a.id,
        platform: a.platform,
        account_username: a.username ?? '',
        account_display_name: a.name ?? '',
        account_avatar_url: a.avatar_url ?? undefined,
        is_active: true,
        connection_status: a.connection_status ?? undefined,
        user_id: a.connected_by ?? '',
      }));
    setAccounts(selectable);
    setPanelAccounts(res.accounts.filter((a) => a.can_post && a.is_active !== false && a.platform !== 'whatsapp').map((a) => ({
      id: a.id, platform: a.platform, name: a.name ?? '', handle: a.username, connection_status: a.connection_status,
    })));
    setDataLoaded(true);
    if (selectable.length > 0) setPreviewPlatform((p) => (selectable.some((a) => a.platform === p) ? p : selectable[0].platform));
  }, [workspace]);

  useEffect(() => { loadAccounts(); }, [loadAccounts]);

  // ── Autosave of the unsent text ──
  // Kept in this browser only, per user and workspace. Uploaded files are not kept. Nothing is saved
  // while a saved post or an AI draft is opened from a link, and not before the person has chosen
  // Restore or Discard on an earlier entry.
  const storeKey = user && workspace ? autosaveKey(user.id, workspace.id) : null;
  const [pendingRestore, setPendingRestore] = useState<ComposeSnapshot | null>(null);
  const [autosaveOn, setAutosaveOn] = useState(false);
  const restoreChecked = useRef(false);
  useEffect(() => {
    if (!storeKey || !dataLoaded || restoreChecked.current) return;
    restoreChecked.current = true;
    const params = new URLSearchParams(window.location.search);
    if (params.get('post') || params.get('copy') || params.get('draft')) return;
    if (hasPrefill(parsePrefill(window.location.search, mediaBucketBase()))) { setAutosaveOn(true); return; }
    const saved = loadSnapshot(storeKey);
    if (saved) setPendingRestore(saved); else setAutosaveOn(true);
  }, [storeKey, dataLoaded]);

  useEffect(() => {
    if (!storeKey || !autosaveOn || editingPost) return;
    const timer = window.setTimeout(() => {
      saveSnapshot(storeKey, { content, hashtags, linkUrl, accountIds: selectedAccounts, scheduleMode, scheduledAt, savedAt: Date.now() });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [storeKey, autosaveOn, editingPost, content, hashtags, linkUrl, selectedAccounts, scheduleMode, scheduledAt]);

  const restoreAutosave = () => {
    if (!pendingRestore) return;
    const snap = pendingRestore;
    setContent(snap.content);
    setHashtags(snap.hashtags);
    setLinkUrl(snap.linkUrl);
    if (snap.linkUrl) setShowAdvanced(true);
    const still = snap.accountIds.filter((id) => accounts.some((a) => a.id === id));
    setSelectedAccounts(still);
    const first = accounts.find((a) => still.includes(a.id));
    if (first) setPreviewPlatform(first.platform);
    setScheduleMode(snap.scheduleMode);
    setScheduledAt(snap.scheduledAt);
    setPendingRestore(null);
    setAutosaveOn(true);
  };
  const discardAutosave = () => {
    if (storeKey) clearSnapshot(storeKey);
    setPendingRestore(null);
    setAutosaveOn(true);
  };

  const insertEmoji = (emoji: string) => insertText(emoji);

  const insertText = (emoji: string) => {
    const ta = textareaRef.current;
    const cur = openTabText();
    const start = ta?.selectionStart ?? cur.length;
    const end = ta?.selectionEnd ?? cur.length;
    const next = insertAtCursor(cur, emoji, start, end);
    setOpenTabText(next.text);
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.cursor, next.cursor);
    });
  };

  useEffect(() => {
    if (!user || !workspace) return;
    supabase.from('post_templates').select('*').eq('workspace_id', workspace.id).eq('is_active', true).limit(20)
      .then((tmplRes) => {
        if (tmplRes.error) toast({ title: 'Could not load compose data', description: tmplRes.error.message, variant: 'destructive' });
        setTemplates(tmplRes.data ?? []);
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

  // Links from the media studio (?media=) and from feed items (?text=&link=) fill the editor. Only files in our
  // own media bucket and http(s) links are accepted.
  const studioMediaLoaded = useRef(false);
  useEffect(() => {
    if (studioMediaLoaded.current) return;
    studioMediaLoaded.current = true;
    const f = parsePrefill(window.location.search, mediaBucketBase());
    if (f.media) setMediaUrls([f.media]);
    if (f.text) setContent(f.text);
    if (f.link) { setLinkUrl(f.link); setShowAdvanced(true); }
  }, []);

  // "Edit" opens a saved post: a draft, or one that waits for its time. Only the user's own posts load, and
  // saving updates that row instead of adding a second one. "Duplicate" (?copy=) fills the editor with a copy
  // of any post the person can read; nothing is saved until they save, and it is saved as a new post.
  const postLoaded = useRef(false);
  useEffect(() => {
    if (!user || !workspace || postLoaded.current || !dataLoaded) return;
    const params = new URLSearchParams(window.location.search);
    const copyId = params.get('post') ? null : params.get('copy');
    const postId = params.get('post') ?? copyId;
    postLoaded.current = true;
    if (!postId) return;
    (async () => {
      const { data: found, error } = await supabase.from('publishing_posts').select('*').eq('id', postId).maybeSingle();
      if (copyId) {
        if (error || !found || (found.workspace_id && found.workspace_id !== workspace.id)) {
          toast({ title: 'Could not copy the post', description: error?.message ?? 'It was not found, or you do not have access to it.', variant: 'destructive' });
          return;
        }
      } else if (error || !isOwnEditable(found, user.id, workspace.id)) {
        toast({ title: 'Could not open the post', description: error?.message ?? 'It was not found, it is not your post, or it was already sent.', variant: 'destructive' });
        return;
      }
      // A copy takes the text, media, account and options. It has no time, no repeat, no tags and no approval.
      const data = copyId
        ? { ...duplicateRow(found, 'draft')!, id: found.id, metadata: found.metadata, approval_status: null }
        : found;
      if (copyId) window.history.replaceState(null, '', window.location.pathname);
      else setEditingPost({ id: data.id, accountId: data.social_account_id ?? null, approval_status: data.approval_status ?? null });
      setContent(data.content ?? '');
      setMediaUrls(data.media_urls ?? []);
      setLinkUrl(data.link_url ?? '');
      if (data.link_url) setShowAdvanced(true);
      setFirstComment(data.first_comment ?? '');
      const meta = data.metadata && typeof data.metadata === 'object' && !Array.isArray(data.metadata) ? data.metadata as Record<string, unknown> : {};
      if (!copyId) setPostMeta(meta);
      setNetOpts(networkOptionsFrom(meta));
      setShortenChoice(typeof meta.shortenLinks === 'boolean' ? meta.shortenLinks : null);
      if (!copyId) tagIdsOfPost(data.id).then(setTagIds);
      setAltTexts(altMapFrom(data.media_urls, data.media_alt_texts));
      setThumbnailUrl(data.video_thumbnail_url ?? null);
      if (data.recurrence) {
        const r = repeatInputFrom(data.recurrence);
        setRepeatFreq(r.freq); setRepeatInterval(r.interval); setRepeatEnd(r.end); setRepeatUntil(r.until); setRepeatCount(r.count);
      }
      if (data.scheduled_at) {
        setScheduleMode('schedule');
        setScheduledAt(toLocalInputValue(new Date(data.scheduled_at)));
      } else if (!copyId) {
        setScheduleMode('draft');
      }
      const acct = accounts.find((a) => a.id === data.social_account_id);
      if (acct) { setSelectedAccounts([acct.id]); setPreviewPlatform(acct.platform); }
      else toast({ title: 'Choose an account', description: 'The account of this post is not available to you. Pick another one to save it.', variant: 'destructive' });
    })();
  }, [user, workspace, dataLoaded, accounts]);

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
    // Supabase sends the request only once it is awaited or given a then(). The count is
    // not worth interrupting the post for, so a failure is only logged.
    const useCount = (tmpl.use_count ?? 0) + 1;
    supabase.from('post_templates').update({ use_count: useCount }).eq('id', tmpl.id).then(
      ({ error }) => {
        if (error) { console.warn('[compose] template use count not saved:', error.message); return; }
        setTemplates((prev) => prev.map((t) => t.id === tmpl.id ? { ...t, use_count: useCount } : t));
      },
      (err) => console.warn('[compose] template use count not saved:', err),
    );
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
    let toUpload = files;
    const markErrors: string[] = [];
    if (applyMark && watermarkReady(mark)) {
      const marked = await watermarkFiles(files, mark!);
      toUpload = marked.files;
      markErrors.push(...marked.errors);
    }
    const result = toUpload.length > 0 ? await uploadMedia(toUpload, user.id, workspace.id, setUploadPercent) : { uploaded: [], errors: [] as string[] };
    setUploading(false);
    setMediaErrors([...markErrors, ...result.errors]);
    setMediaSizes((prev) => {
      const next = { ...prev };
      for (const m of result.uploaded) {
        const f = toUpload.find((x) => x.name.slice(0, 200) === m.name);
        if (f) next[m.file_url] = f.size;
      }
      return next;
    });
    setMediaUrls((prev) => [...prev, ...result.uploaded.map((m) => m.file_url)]);
  };

  // Files from Unsplash, Google Drive, Dropbox or Canva are already copied into the library.
  const addImported = (items: UploadedMedia[]) => {
    setMediaUrls((prev) => [...prev, ...items.map((m) => m.file_url).filter((u) => !prev.includes(u))]);
  };

  // The edited picture is saved as a new file and takes the place of the old one in this post.
  const saveEdited = async (file: File) => {
    if (!user || !workspace || !editing) throw new Error('Your workspace is still loading. Try again in a moment.');
    const { index } = editing;
    const oldUrl = mediaUrls[index];
    const result = await uploadMedia([file], user.id, workspace.id);
    const added = result.uploaded[0];
    if (result.errors.length > 0 || !added) throw new Error(result.errors[0] ?? 'The upload failed.');
    setMediaSizes((prev) => ({ ...prev, [added.file_url]: file.size }));
    setAltTexts((prev) => (prev[oldUrl] ? { ...prev, [added.file_url]: prev[oldUrl] } : prev));
    setMediaUrls((prev) => (prev[index] === oldUrl ? prev.map((u, j) => (j === index ? added.file_url : u)) : [...prev, added.file_url]));
  };

  const handleThumbnail = async (file: File | undefined) => {
    if (!file || thumbUploading) return;
    if (!user || !workspace) { setThumbError('Your workspace is still loading. Try again in a moment.'); return; }
    const problem = thumbnailProblem(file);
    if (problem) { setThumbError(problem); return; }
    setThumbError('');
    setThumbUploading(true);
    const result = await uploadMedia([file], user.id, workspace.id);
    setThumbUploading(false);
    if (result.errors.length > 0 || result.uploaded.length === 0) { setThumbError(result.errors[0] ?? 'The upload failed.'); return; }
    setThumbnailUrl(result.uploaded[0].file_url);
  };

  const insertSaved = (text: string, kind: 'caption' | 'hashtag_group') => {
    if (kind === 'hashtag_group') setHashtags((h) => appendSaved(h, text, 'hashtag_group').replace(/\n/g, ' '));
    else setContent((c) => appendSaved(c, text, 'caption'));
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

  // The editor shows the original draft, or the caption of one network.
  const openTabText = () => (tabKey === 'original' ? content : tabText(tabKey, content, platformCaptions));
  const setOpenTabText = (v: string) => {
    if (tabKey === 'original') { setContent(v); return; }
    setUseCustomCaptions(true);
    setPlatformCaptions((prev) => ({ ...prev, [tabKey]: v }));
  };

  /** The full text one network receives: its caption plus the hashtags. */
  const textFor = (platform: string) =>
    buildPostText(captionFor(platform, content, platformCaptions, useCustomCaptions), hashtags);
  const usageFor = (platform: string) => usageOf(platform, textFor(platform), mediaUrls.length > 0);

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

  const hasVideo = mediaUrls.some(isVideoUrl);
  const hasImage = mediaUrls.some((u) => !isVideoUrl(u));
  const mediaItems = mediaUrls.map((url) => ({ url, sizeBytes: mediaSizes[url] ?? null }));
  const captionByPlatform: Record<string, string> = {};
  for (const id of selectedAccounts) {
    const plat = accounts.find((a) => a.id === id)?.platform;
    if (plat) captionByPlatform[plat] = textFor(plat);
  }

  const handlePublish = async (kind: SubmitKind) => {
    const mode = modeOfKind(kind);
    const sendForApproval = kind === 'review' || usesApproval(mode, approval.needs);
    if (!user || selectedAccounts.length === 0 || !content.trim()) {
      toast({ title: 'Missing required fields', description: 'Select at least one account and add content.', variant: 'destructive' });
      return;
    }
    const targets = selectedAccounts
      .map((id) => accounts.find((a) => a.id === id))
      .filter((a): a is SocialAccount => !!a);

    // ── Validation (nothing is written until all checks pass) ──
    if (workspace && !approval.ready) {
      toast({ title: 'Your role is still loading', description: 'Try again in a moment.', variant: 'destructive' });
      return;
    }
    const badAcct = targets.find((a) => a.connection_status && a.connection_status !== 'connected');
    if (badAcct) {
      toast({ title: 'Account needs reconnecting', description: `${badAcct.account_display_name || badAcct.account_username} is not connected. Reconnect it on the Accounts page.`, variant: 'destructive' });
      return;
    }
    if (mode !== 'draft') {
      const overAcct = targets.find((a) => usageFor(a.platform).over);
      if (overAcct) {
        toast({ title: 'Text too long', description: `Over the ${NETWORKS[overAcct.platform]?.label ?? overAcct.platform} limit.`, variant: 'destructive' });
        return;
      }
      const blockedBy = Object.entries(allMediaProblems(targets.map((a) => a.platform), mediaItems, captionByPlatform)).find(([, v]) => v.blocking.length > 0);
      if (blockedBy) {
        toast({ title: `${NETWORKS[blockedBy[0]]?.label ?? blockedBy[0]}: media problem`, description: blockedBy[1].blocking[0], variant: 'destructive' });
        return;
      }
      const optionProblem = networkOptionProblems(netOpts, targets.map((a) => a.platform), mediaUrls, isVideoUrl).find((x) => x.blocking);
      if (optionProblem) {
        toast({ title: `${NETWORKS[optionProblem.platform]?.label ?? optionProblem.platform}: options`, description: optionProblem.message, variant: 'destructive' });
        return;
      }
      const needMedia = targets.find((a) => MEDIA_REQUIRED_PLATFORMS.includes(a.platform));
      if (needMedia && mediaUrls.length === 0) {
        toast({ title: 'Media required', description: `${NETWORKS[needMedia.platform]?.label ?? needMedia.platform} posts need an image or video.`, variant: 'destructive' });
        return;
      }
    }
    let scheduledIso: string | null = null;
    if (mode === 'schedule') {
      scheduledIso = scheduledAt ? localInputToUtcIso(scheduledAt) : null;
      if (!scheduledIso) { toast({ title: 'Pick a date/time', variant: 'destructive' }); return; }
      if (new Date(scheduledIso).getTime() < Date.now() + 60_000) {
        toast({ title: 'Pick a future time', description: 'Schedule at least one minute from now.', variant: 'destructive' });
        return;
      }
    }
    const commentCheck = checkFirstComment(firstComment, targets.map((a) => a.platform));
    if (commentCheck.error) { toast({ title: 'First comment', description: commentCheck.error, variant: 'destructive' }); return; }
    let recurrence: Recurrence | null = null;
    if (mode === 'schedule') {
      const rec = buildRecurrence({
        freq: repeatFreq, interval: repeatInterval, end: repeatEnd, until: repeatUntil, count: repeatCount,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, startDate: scheduledAt.slice(0, 10),
      });
      if (!rec.ok) { toast({ title: 'Repeat', description: rec.error, variant: 'destructive' }); return; }
      recurrence = rec.value;
    }

    setPublishing(true);
    const nameOf = (a: SocialAccount) =>
      `${NETWORKS[a.platform]?.label ?? a.platform} (${a.account_display_name || a.account_username})`;
    const succeeded: string[] = [];
    const failures: string[] = [];
    const savedIds: string[] = [];
    let submitError: string | null = null;
    const slotOf: Record<string, string> = {};
    let editedOk = false;
    let tagFailed = false;
    try {
      // Queue mode: the database gives each account its next free time (ADR-018).
      if (mode === 'queue') {
        if (!workspace) { toast({ title: 'Your workspace is still loading', variant: 'destructive' }); return; }
        for (const acct of targets) {
          const r = await nextQueueSlots(acct.id, workspace.id, 1);
          if (r.error || !r.slots[0]) {
            toast({
              title: `${nameOf(acct)}: no queue time`,
              description: r.error ?? NO_SLOT_TEXT,
              variant: 'destructive',
              action: <ToastAction altText="Open queue templates" onClick={() => { window.location.href = '/dashboard/setup/queue-templates'; }}>Queue templates</ToastAction>,
            });
            return;
          }
          slotOf[acct.id] = r.slots[0];
        }
      }

      const plan = planRows(targets.map((a) => a.id), editingPost);
      for (const acct of targets) {
        const label = nameOf(acct);
        const finalContent = textFor(acct.platform);
        const finalLink = linkUrl ? buildUtmUrl(linkUrl) : '';
        const { shortenLinks: _old, ...otherMeta } = postMeta;
        const saveOverride = overrideToSave(shortenChoice, shortenDefault, findLinks(`${finalContent}\n${firstComment}`).length > 0);
        const baseMeta = withNetworkMeta(otherMeta, netOpts, targets.map((a) => a.platform), mediaUrls.filter((u) => !isVideoUrl(u)));
        const fields = {
          metadata: saveOverride === null ? baseMeta : { ...baseMeta, shortenLinks: saveOverride },
          social_account_id: acct.id,
          platform: acct.platform,
          content: finalContent,
          title: finalContent.slice(0, 80),
          // A post that needs approval is only ever stored as a draft with its wanted time.
          status: rowStatus(mode, approval.needs),
          scheduled_at: rowScheduledAt(mode, scheduledIso, slotOf[acct.id] ?? null),
          media_urls: mediaUrls,
          link_url: finalLink,
          recurrence,
          first_comment: cleanFirstComment(firstComment),
          media_alt_texts: buildAltTexts(mediaUrls, altTexts, isVideoUrl),
          video_thumbnail_url: cleanThumbnail(thumbnailUrl, hasVideo),
        };

        let rowId: string;
        if (editingPost && plan.updateAccountId === acct.id) {
          const { data: upd, error: updErr } = await supabase.from('publishing_posts').update(fields)
            .eq('id', editingPost.id).eq('user_id', user.id).in('status', EDITABLE_STATUSES).select('id');
          if (updErr || !upd?.length) {
            failures.push(`${label}: ${updErr?.message ?? 'this post can no longer be changed'}`);
            continue;
          }
          rowId = editingPost.id;
          editedOk = true;
        } else {
          const { data: row, error: insErr } = await supabase.from('publishing_posts').insert({
            user_id: user.id,
            workspace_id: workspace?.id,
            ...fields,
          }).select('id').single();
          if (insErr || !row) {
            failures.push(`${label}: ${insErr?.message ?? 'could not save post'}`);
            continue;
          }
          rowId = row.id;
        }

        // Tags are a separate list. A tag failure never stops the post.
        if (workspace && (tagIds.length > 0 || editingPost)) {
          const tagErr = await setPostTags(workspace.id, rowId, tagIds);
          if (tagErr) tagFailed = true;
        }

        // Posts that need approval are sent for approval in one call after every row is saved.
        if (mode === 'now' && !sendForApproval) {
          const res = await publishPost(rowId);
          if (!res.success) { failures.push(`${label}: ${res.error ?? 'publish failed'} (see Failed Posts)`); continue; }
        }
        savedIds.push(rowId);
        succeeded.push(acct.id);
      }

      if (mode === 'queue' && savedIds.length > 0) {
        const markErr = await markPostsQueued(savedIds);
        if (markErr) console.warn('[compose] queue mark not saved:', markErr);
      }
      if (sendForApproval && savedIds.length > 0) {
        submitError = await submitPostsForApproval(savedIds);
      }
    } catch (err: any) {
      // Every account before this one has an outcome, in order.
      const rest = targets.slice(succeeded.length + failures.length);
      failures.push(...rest.map((a) => `${nameOf(a)}: ${err?.message ?? 'Unexpected error'}`));
    } finally {
      setPublishing(false);
    }

    if (editedOk) {
      setEditingPost(null);
      window.history.replaceState(null, '', window.location.pathname);
    }
    if (submitError && kind === 'review') {
      toast({ title: 'Saved as draft, not shared', description: `${submitError} Your draft is kept. Your team can still comment on it from Drafts.`, variant: 'destructive' });
    } else if (submitError) {
      // The drafts exist and stay. Posting never goes ahead without approval.
      toast({
        title: 'Saved as drafts, not sent for approval',
        description: `${submitError} Your drafts are kept. Open Drafts and select Send for approval to try again.`,
        variant: 'destructive',
      });
    } else if (succeeded.length > 0) {
      const worked = targets.filter((a) => succeeded.includes(a.id)).map(nameOf);
      const queueTimes = mode === 'queue'
        ? targets.filter((a) => succeeded.includes(a.id)).map((a) => `${nameOf(a)}: ${slotLabel(slotOf[a.id], workspace?.timezone)}`).join('; ')
        : '';
      const when = sendForApproval ? (kind === 'review' ? 'Saved and shared for review' : 'Sent for approval')
        : mode === 'schedule' ? `Scheduled for ${formatStamp(new Date(scheduledAt), loc)}`
        : mode === 'queue' ? 'Added to queue'
        : mode === 'draft' ? 'Saved as draft' : 'Published';
      const note = approvalNotice(mode, approval.needs);
      toast(failures.length > 0
        ? { ...partialResult(when, worked, failures), variant: 'destructive' }
        : { title: `${when} (${succeeded.length} account${succeeded.length !== 1 ? 's' : ''})`, description: queueTimes || (note ?? undefined), variant: 'success' });
    }
    if (tagFailed) toast({ title: 'Tags not saved', description: 'The post was saved, but its tags could not be added. Edit the post to add them again.', variant: 'destructive' });
    if (failures.length > 0) {
      if (succeeded.length === 0 && failures.some(isLockedPublishMessage)) {
        // The workspace has no plan after its free trial (ADR-014).
        toast({
          title: LOCKED_TITLE,
          description: 'Choose a plan to publish again. Nothing was published.',
          variant: 'destructive',
          action: <ToastAction altText="Choose a plan" onClick={() => { window.location.href = '/billing'; }}>Choose a plan</ToastAction>,
        });
      } else if (succeeded.length === 0) toast({ title: `${failures.length} failed`, description: failures.join('; '), variant: 'destructive' });
      setSelectedAccounts((prev) => prev.filter((id) => !succeeded.includes(id)));
    } else if (succeeded.length > 0) {
      setContent('');
      setPlatformCaptions({});
      setSelectedAccounts([]);
      setMediaUrls([]);
      setHashtags('');
      setLinkUrl('');
      setScheduledAt('');
      setFirstComment('');
      setShortenChoice(null);
      setPostMeta({});
      setTagIds([]);
      setAltTexts({});
      setThumbnailUrl(null);
      setRepeatFreq('none');
      if (storeKey) clearSnapshot(storeKey);
    }
  };

  const activePlatforms = Array.from(new Set(selectedAccounts.map((id) => accounts.find((a) => a.id === id)?.platform).filter(Boolean) as string[]));
  // The preview never stays on a network whose accounts were all deselected.
  const activeKey = activePlatforms.join(',');
  useEffect(() => {
    const active = activeKey ? activeKey.split(',') : [];
    if (active.length > 0) setPreviewPlatform((p) => (active.includes(p) ? p : active[0]));
  }, [activeKey]);
  // Next queue time of each selected account, read only when the person opens the queue times.
  const selKey = selectedAccounts.join(',');
  useEffect(() => {
    if (!workspace || !showQueue || !selKey) { setQueueSlots({}); return; }
    const ids = selKey.split(',').slice(0, 20);
    let stale = false;
    setQueueLoading(true);
    Promise.all(ids.map(async (id) => {
      const r = await nextQueueSlots(id, workspace.id, 1);
      return [id, { iso: r.slots[0] ?? null, error: r.error }] as const;
    })).then((rows) => { if (stale) return; setQueueSlots(Object.fromEntries(rows)); setQueueLoading(false); });
    return () => { stale = true; };
  }, [workspace, showQueue, selKey]);
  const primaryPlatform = activePlatforms[0] ?? previewPlatform;
  // A tab of a network that is no longer selected falls back to the original draft.
  const tabKey = captionTab !== 'original' && activePlatforms.includes(captionTab) ? captionTab : 'original';
  // Networks that post the main text. One that is over its limit is shown first.
  const mainTextPlatforms = (activePlatforms.length > 0 ? activePlatforms : [primaryPlatform])
    .filter((p) => !useCustomCaptions || platformCaptions[p] === undefined);
  const countedPlatform = mainTextPlatforms.find((p) => usageFor(p).over) ?? mainTextPlatforms[0];
  const mainUsage = countedPlatform ? usageFor(countedPlatform) : null;
  const overLimit = mainUsage?.over ?? false;
  const overLimitPlatforms = activePlatforms.filter((p) => usageFor(p).over);
  // A draft may be saved at any length.
  const textBlocked = scheduleMode !== 'draft' && overLimitPlatforms.length > 0;

  const problems = allMediaProblems(activePlatforms, mediaItems, captionByPlatform);
  const mediaBlocked = scheduleMode !== 'draft' && Object.values(problems).some((v) => v.blocking.length > 0);

  const previewAccount = accounts.find((a) => a.platform === previewPlatform);
  const pickerAccounts: PickerAccount[] = accounts.map((a) => ({
    id: a.id, platform: a.platform, name: a.account_display_name, handle: a.account_username, connection_status: a.connection_status,
  }));

  // Tells the user why the main button is disabled.
  const blockedReason = publishing ? ''
    : uploading ? 'Wait for the upload to finish.'
    : selectedAccounts.length === 0 ? 'Select at least one account to continue.'
    : !content.trim() ? 'Write some content to continue.'
    : textBlocked ? `Shorten the text to fit the limit: ${overLimitPlatforms.map((p) => NETWORKS[p]?.label ?? p).join(', ')}.`
    : mediaBlocked ? 'Fix the media problem shown in step 2.'
    : workspace && !approval.ready ? 'Your role is still loading.'
    : '';

  const mediaNeededBy = scheduleMode === 'draft' ? [] : activePlatforms.filter((p) => MEDIA_REQUIRED_PLATFORMS.includes(p));
  const readyToSend = !blockedReason && (scheduleMode !== 'schedule' || !!scheduledAt);

  const noDraft = publishing || uploading || selectedAccounts.length === 0 || !content.trim();
  const noSend = noDraft || textBlocked || mediaBlocked || (!!workspace && !approval.ready);
  const focusDate = () => window.setTimeout(() => {
    const el = document.getElementById('compose-schedule-at');
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.focus();
  }, 150);
  // First press opens the date. Once a date is chosen, the same button schedules.
  const clickSchedule = () => {
    if (approval.needs) { handlePublish(scheduleMode === 'schedule' ? 'schedule' : 'now'); return; }
    if (scheduleMode === 'schedule' && scheduledAt) { handlePublish('schedule'); return; }
    setScheduleMode('schedule');
    focusDate();
  };
  const scheduleRecurring = () => {
    setScheduleMode('schedule');
    if (repeatFreq === 'none') setRepeatFreq('weekly');
    focusDate();
  };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title={editingPost ? 'Edit post' : 'Compose post'}
        description={editingPost ? 'Your changes are saved to this post. It is not posted twice.' : 'Create and schedule content across all platforms'}
        actions={
          <Button variant="outline" asChild>
            <Link href="/dashboard/publish/import"><FileUp className="mr-2 h-4 w-4" aria-hidden="true" />Import from CSV</Link>
          </Button>
        }
      />

      <nav aria-label="Create post sections" className="scrollbar-none mb-6 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border">
        {[
          { label: 'Create Post', href: null as string | null, icon: Plus },
          { label: 'AI', href: '/dashboard/generate', icon: Sparkles },
          { label: 'Drafts', href: '/dashboard/publish/posts?status=draft', icon: FileText },
          { label: 'Feed Content', href: '/dashboard/feeds', icon: Rss },
        ].map((t) => t.href === null ? (
          <span key={t.label} aria-current="page" className="-mb-px flex min-h-11 shrink-0 items-center gap-2 border-b-2 border-primary px-4 text-sm font-semibold text-primary">
            <t.icon className="h-4 w-4" aria-hidden="true" />{t.label}
          </span>
        ) : (
          <Link key={t.label} href={t.href} className={`-mb-px flex min-h-11 shrink-0 items-center gap-2 border-b-2 border-transparent px-4 text-sm font-medium text-muted-foreground hover:text-foreground ${FOCUS}`}>
            <t.icon className="h-4 w-4" aria-hidden="true" />{t.label}
          </Link>
        ))}
      </nav>

      {pendingRestore && (
        <div role="region" aria-label="Unsent post found" className="mb-6 flex flex-col gap-3 rounded-lg bg-info-soft p-4 text-sm text-info sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0 break-words">
            You have an unsent post from {formatStamp(new Date(pendingRestore.savedAt), loc)}: “{pendingRestore.content.trim().slice(0, 80) || pendingRestore.hashtags.slice(0, 80) || pendingRestore.linkUrl.slice(0, 80)}”
          </p>
          <div className="flex shrink-0 gap-2">
            <Button size="sm" className="h-10" onClick={restoreAutosave}>Restore</Button>
            <Button size="sm" variant="outline" className="h-10" onClick={discardAutosave}>Discard</Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_24rem]">
        {/* ── Left: Editor ── */}
        <div className="min-w-0 space-y-6 [&_button]:scroll-mb-32 [&_input]:scroll-mb-32 [&_textarea]:scroll-mb-32">
          {/* Chosen accounts: the list is in the right panel */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">
                {selectedAccounts.length === 0 ? 'No accounts selected' : `${selectedAccounts.length} account${selectedAccounts.length === 1 ? '' : 's'} selected`}
              </p>
              {selectedAccounts.length > 0 && (
                <p className="truncate text-sm text-muted-foreground">
                  {selectedAccounts.slice(0, 3).map((id) => accounts.find((a) => a.id === id)?.account_display_name || accounts.find((a) => a.id === id)?.account_username).filter(Boolean).join(', ')}
                  {selectedAccounts.length > 3 ? ` and ${selectedAccounts.length - 3} more` : ''}
                </p>
              )}
            </div>
            <Button variant="outline" onClick={() => { setRightTab('accounts'); document.getElementById('compose-side')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
              {selectedAccounts.length === 0 ? 'Choose accounts' : 'Change accounts'}
            </Button>
          </div>
          {accountsError && (
            <div role="alert" className="flex flex-col items-start gap-3 rounded-lg bg-destructive-soft p-4 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between">
              <p className="min-w-0 break-words">Could not load your accounts. {accountsError}</p>
              <Button variant="outline" onClick={() => { setDataLoaded(false); loadAccounts(); }}>Retry</Button>
            </div>
          )}
          {dataLoaded && !accountsError && accounts.length === 0 && (
            <div className="flex flex-col items-start gap-4 rounded-lg bg-muted p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">No accounts you can post to</p>
              <Button variant="outline" asChild><Link href="/dashboard/accounts">Connect social accounts</Link></Button>
            </div>
          )}

          {/* Content */}
          <Panel
            step={1}
            done={!!content.trim() && !textBlocked}
            title="Content"
            aside={
              <div className="flex flex-wrap gap-2">
                {user && workspace && (
                  <SavedCaptions userId={user.id} workspaceId={workspace.id} captionText={content} hashtagText={hashtags} onInsert={insertSaved} />
                )}
                <Button variant="outline" onClick={() => setShowTemplates(true)}>
                  <Layers className="mr-2 h-4 w-4" aria-hidden="true" />Templates
                </Button>
              </div>
            }
          >
            <div className="space-y-5">
              <div>
                {activePlatforms.length > 0 && (
                  <Tabs value={tabKey} onValueChange={setCaptionTab} className="mb-3">
                    <TabsList aria-label="Text for" className="max-w-full">
                      <TabsTrigger value="original">Original draft</TabsTrigger>
                      {activePlatforms.map((p) => (
                        <TabsTrigger key={p} value={p} className="gap-1.5">
                          <PlatformIcon platform={p} className="h-4 w-4" />
                          <span className="sr-only sm:not-sr-only">{NETWORKS[p]?.label ?? p}</span>
                          {tabIsCustom(p, content, platformCaptions) && <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-label="Has its own text" />}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                )}
                <div className="mb-2 flex items-center justify-between gap-3">
                  <label htmlFor="compose-content" className="text-sm font-semibold text-foreground">
                    {tabKey === 'original' ? 'Original draft *' : `${NETWORKS[tabKey]?.label ?? tabKey} text`}
                  </label>
                  <span id="compose-content-count" className={`text-xs font-medium tabular-nums ${(tabKey === 'original' ? overLimit : usageFor(tabKey).over) ? 'text-destructive' : 'text-muted-foreground'}`}>
                    {tabKey !== 'original' ? `${usageFor(tabKey).length}/${usageFor(tabKey).limit}`
                      : mainUsage && activePlatforms.length === 0
                        ? `${mainUsage.length} characters`
                      : mainUsage && countedPlatform
                        ? `${NETWORKS[countedPlatform]?.label ?? countedPlatform}: ${mainUsage.length}/${mainUsage.limit}`
                        : 'Every network has its own caption'}
                  </span>
                </div>
                {/* Toolbar */}
                <div role="toolbar" aria-label="Post tools" className="mb-2 flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" size="sm" className="h-10"
                    onClick={() => (canDo('upload_media') ? fileInputRef.current?.click() : openLibrary())} pending={uploading}>
                    <ImageIcon className="mr-1.5 h-4 w-4" aria-hidden="true" />Media
                  </Button>
                  <EmojiPicker onPick={insertEmoji} />
                  {workspace && <FieldPicker workspaceId={workspace.id} onPick={insertText} />}
                  {workspace && <MentionPicker workspaceId={workspace.id} platforms={activePlatforms} onPick={(t) => insertText(t.startsWith(' ') ? t : ` ${t} `)} />}
                  <Button type="button" variant="outline" size="sm" className="h-10" onClick={() => document.getElementById('compose-hashtags')?.focus()}>
                    <Hash className="mr-1.5 h-4 w-4" aria-hidden="true" />Hashtag
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="h-10" aria-expanded={showAdvanced}
                    onClick={() => { setShowAdvanced(true); window.setTimeout(() => document.getElementById('compose-utm-source')?.focus(), 250); }}>
                    <LinkIcon className="mr-1.5 h-4 w-4" aria-hidden="true" />UTM
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="h-10" onClick={openLibrary}>
                    <Layers className="mr-1.5 h-4 w-4" aria-hidden="true" />Post from library
                  </Button>
                  <ComposeAiDialog currentText={openTabText()} platform={tabKey === 'original' ? (activePlatforms[0] ?? 'general') : tabKey}
                    onUse={(text, how) => (how === 'replace' ? setOpenTabText(text) : insertText(text))} />
                </div>
                <Textarea id="compose-content" ref={textareaRef} value={openTabText()} onChange={(e) => setOpenTabText(e.target.value)}
                  aria-describedby="compose-content-count" aria-invalid={tabKey === 'original' ? overLimit : usageFor(tabKey).over}
                  placeholder={tabKey === 'original' ? 'Write your post content here… Use #hashtags, @mentions, or insert a template.' : `Text for ${NETWORKS[tabKey]?.label ?? tabKey}`}
                  className={`min-h-[220px] resize-y text-base leading-relaxed ${(tabKey === 'original' ? overLimit : usageFor(tabKey).over) ? 'border-destructive' : ''}`} />
                {tabKey !== 'original' && (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      {tabIsCustom(tabKey, content, platformCaptions) ? 'This network posts its own text.' : 'Same as the original draft. Edit it to give this network its own text.'}
                    </p>
                    {platformCaptions[tabKey] !== undefined && (
                      <Button type="button" variant="ghost" size="sm" onClick={() => setPlatformCaptions((prev) => { const n = { ...prev }; delete n[tabKey]; return n; })}>
                        Use original text
                      </Button>
                    )}
                  </div>
                )}
              </div>

              <ShortLinkOption text={`${content}\n${Object.values(platformCaptions).join('\n')}\n${firstComment}`}
                workspaceDefault={shortenDefault} choice={shortenChoice} onChange={setShortenChoice} />

              {activePlatforms.map((p) => {
                const warning = textWarning(p, textFor(p));
                return warning && <Notice key={p} tone="warning">{warning}</Notice>;
              })}

              {/* Hashtags */}
              <div>
                <label htmlFor="compose-hashtags" className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Hash className="h-4 w-4 text-muted-foreground" aria-hidden="true" />Hashtags
                </label>
                <Input id="compose-hashtags" value={hashtags} onChange={(e) => setHashtags(e.target.value)}
                  aria-describedby="compose-hashtags-hint" placeholder="#marketing #socialmedia #content" />
                <p id="compose-hashtags-hint" className="mt-1.5 text-xs text-muted-foreground">Added below the text on every network and counted in its limit.</p>
              </div>

              {workspace && <TagPicker workspaceId={workspace.id} value={tagIds} onChange={setTagIds} canCreate={canManageSetup(role, isOwner)} />}

              {/* First comment */}
              <div>
                <label htmlFor="compose-first-comment" className="mb-2 flex items-center justify-between gap-3 text-sm font-semibold text-foreground">
                  <span className="flex items-center gap-1.5"><MessageCircle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />First comment</span>
                  <span className="text-xs font-medium tabular-nums text-muted-foreground">{firstComment.length}/{FIRST_COMMENT_MAX}</span>
                </label>
                <Textarea id="compose-first-comment" value={firstComment} maxLength={FIRST_COMMENT_MAX} onChange={(e) => setFirstComment(e.target.value)}
                  aria-describedby="compose-first-comment-hint" className="min-h-[80px] resize-y text-sm" placeholder="Optional. Posted as the first comment right after the post." />
                <p id="compose-first-comment-hint" className="mt-1.5 text-xs text-muted-foreground">
                  Works on {FIRST_COMMENT_NETWORKS.map((p) => NETWORKS[p]?.label ?? p).join(', ')}. Other networks skip it. LinkedIn takes up to 1250 characters.
                </p>
                {(() => {
                  const w = checkFirstComment(firstComment, activePlatforms).warning;
                  return w ? <div className="mt-2"><Notice tone="warning">{w}</Notice></div> : null;
                })()}
              </div>

              <NetworkOptionsPanel platforms={activePlatforms} mediaUrls={mediaUrls} isVideo={isVideoUrl} value={netOpts} onChange={setNetOpts}
                userId={user?.id ?? null} problems={networkOptionProblems(netOpts, activePlatforms, mediaUrls, isVideoUrl)}
                accountOf={Object.fromEntries(['instagram', 'facebook'].map((p) => [p, selectedAccounts.find((id) => accounts.find((a) => a.id === id)?.platform === p)]))} />

              {/* Link and tracking: few posts need them */}
              <div>
                <MoreToggle open={showAdvanced} controls="compose-link-options" onClick={() => setShowAdvanced(!showAdvanced)}>
                  Link and UTM tracking
                  {linkUrl && <Badge variant="info" className="ml-2">Link added</Badge>}
                </MoreToggle>
                <Collapse id="compose-link-options" open={showAdvanced}>
                  <div className="mt-3 space-y-5 rounded-lg bg-muted p-4">
                    <div>
                      <label htmlFor="compose-link" className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-foreground">
                        <LinkIcon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />Link URL
                      </label>
                      <Input id="compose-link" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)}
                        placeholder="https://yourwebsite.com/landing-page" />
                    </div>
                    <div className="space-y-4">
                      <p className="text-sm font-semibold text-foreground">UTM Parameters</p>
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div>
                          <label htmlFor="compose-utm-source" className="mb-1.5 block text-xs font-medium text-muted-foreground">utm_source</label>
                          <Input id="compose-utm-source" value={utmSource} onChange={(e) => setUtmSource(e.target.value)}
                            placeholder="instagram" className="bg-background" />
                        </div>
                        <div>
                          <label htmlFor="compose-utm-medium" className="mb-1.5 block text-xs font-medium text-muted-foreground">utm_medium</label>
                          <Input id="compose-utm-medium" value={utmMedium} onChange={(e) => setUtmMedium(e.target.value)}
                            placeholder="social" className="bg-background" />
                        </div>
                      </div>
                      {linkUrl && utmSource && (
                        <p className="break-all text-xs text-muted-foreground">{buildUtmUrl(linkUrl)}</p>
                      )}
                    </div>
                  </div>
                </Collapse>
              </div>
            </div>
          </Panel>

          {/* Media */}
          <Panel
            step={2}
            done={mediaUrls.length > 0 && !mediaBlocked}
            title="Media"
            aside={mediaUrls.length > 0
              ? <Badge variant="info">{mediaUrls.length} added</Badge>
              : <span className={`text-sm ${mediaNeededBy.length > 0 ? 'font-medium text-warning' : 'text-muted-foreground'}`}>
                  {mediaNeededBy.length > 0 ? `Needed for ${mediaNeededBy.map((p) => NETWORKS[p]?.label ?? p).join(', ')}` : 'Optional'}
                </span>}
          >
            <div className="space-y-4">
              <div>
                <input ref={fileInputRef} type="file" multiple accept={ACCEPTED_MEDIA} className="hidden" aria-label="Upload media files"
                  onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; handleUpload(files); }} />
                <div className="grid gap-2 sm:flex sm:flex-wrap">
                  {canDo('upload_media') && (
                    <Button variant="outline" onClick={() => fileInputRef.current?.click()} pending={uploading}>
                      <Upload className="mr-2 h-4 w-4" aria-hidden="true" />Upload files
                    </Button>
                  )}
                  <Button variant="outline" onClick={openLibrary}>
                    <ImageIcon className="mr-2 h-4 w-4" aria-hidden="true" />Choose from library
                  </Button>
                  {workspace && canDo('upload_media') && (
                    <ExternalMediaMenu workspaceId={workspace.id} onPick={addImported} disabled={uploading} />
                  )}
                </div>
                {canDo('upload_media') && watermarkReady(mark) && (
                  <label className="mt-3 flex min-h-11 w-fit cursor-pointer items-center gap-3 text-sm text-foreground">
                    <Switch checked={applyMark} onCheckedChange={setApplyMark} aria-label="Add the workspace watermark to images you upload here" />
                    Add watermark to uploaded images
                  </label>
                )}
                {uploading && (
                  <div className="mt-4 animate-fade-in">
                    <p className="mb-1.5 text-sm font-medium tabular-nums text-foreground">Uploading… {uploadPercent}%</p>
                    <Progress value={uploadPercent} className="h-2" aria-hidden="true" />
                  </div>
                )}
                <p className="mt-3 text-xs leading-relaxed text-muted-foreground">JPEG, PNG, WebP, GIF, MP4 or MOV, up to 1 GB each. Uploads are also saved to your library. Files you add here are not part of the automatic text save: add them again if you leave this page.</p>
              </div>
              {mediaErrors.length > 0 && (
                <ul role="alert" className="space-y-1 break-words rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
                  {mediaErrors.map((msg, i) => <li key={i}>{msg}</li>)}
                </ul>
              )}
              <MotionList className="grid grid-cols-2 gap-3 empty:hidden sm:grid-cols-3 xl:grid-cols-4">
                {mediaUrls.map((url, i) => (
                  <div key={`${url}#${mediaUrls.slice(0, i).filter((u) => u === url).length}`} className="relative aspect-square overflow-hidden rounded-lg bg-muted">
                    {isVideoUrl(url) ? (
                      <video src={url} muted preload="metadata" className="w-full h-full object-cover" />
                    ) : (
                      <img src={url} alt="" className="w-full h-full object-cover" />
                    )}
                    {!isVideoUrl(url) && canDo('upload_media') && url.startsWith(mediaBucketBase()) && (
                      <button type="button" aria-label={`Edit image ${i + 1}`}
                        onClick={() => setEditing({ index: i, source: { name: fileNameOf(url, `image-${i + 1}.jpg`), url } })}
                        className="group absolute left-0 top-0 flex h-11 w-11 items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-foreground/80 text-background transition-colors group-hover:bg-primary">
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                      </button>
                    )}
                    <button aria-label="Remove media" onClick={() => setMediaUrls((prev) => prev.filter((_, j) => j !== i))}
                      className="group absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-foreground/80 text-background transition-colors group-hover:bg-destructive">
                        <X className="h-4 w-4" aria-hidden="true" />
                      </span>
                    </button>
                  </div>
                ))}
              </MotionList>
              {hasImage && (
                <div className="space-y-3 rounded-lg bg-muted p-4">
                  <p className="text-sm font-semibold text-foreground">Alt text</p>
                  <p className="text-xs text-muted-foreground">Describes each image for people who use screen readers. Used on Facebook, Instagram, X, LinkedIn, Pinterest, Bluesky and Tumblr.</p>
                  {mediaUrls.map((url, i) => isVideoUrl(url) ? null : (
                    <div key={`${url}#${i}`} className="flex items-center gap-3">
                      <img src={url} alt="" className="h-11 w-11 shrink-0 rounded-md object-cover" />
                      <Input value={altTexts[url] ?? ''} maxLength={ALT_TEXT_MAX} onChange={(e) => setAltTexts((prev) => ({ ...prev, [url]: e.target.value }))}
                        aria-label={`Alt text for image ${i + 1}`} placeholder="Describe this image" className="min-w-0 flex-1 bg-background" />
                    </div>
                  ))}
                </div>
              )}
              {hasVideo && (
                <div className="space-y-3 rounded-lg bg-muted p-4">
                  <p className="text-sm font-semibold text-foreground">Video thumbnail</p>
                  <p className="text-xs text-muted-foreground">Optional cover for the video. JPEG or PNG, up to 2 MB. Used on YouTube and Instagram reels.</p>
                  <input ref={thumbInputRef} type="file" accept="image/jpeg,image/png" className="hidden" aria-label="Upload video thumbnail"
                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; handleThumbnail(f); }} />
                  {thumbnailUrl && (
                    <div className="flex items-center gap-3">
                      <img src={thumbnailUrl} alt="Video thumbnail" className="h-16 w-28 rounded-md object-cover" />
                      <Button type="button" variant="outline" onClick={() => setThumbnailUrl(null)}>Remove</Button>
                    </div>
                  )}
                  <Button type="button" variant="outline" onClick={() => thumbInputRef.current?.click()} pending={thumbUploading}>
                    <Upload className="mr-2 h-4 w-4" aria-hidden="true" />{thumbnailUrl ? 'Replace thumbnail' : 'Upload thumbnail'}
                  </Button>
                  {thumbError && <Notice tone="destructive">{thumbError}</Notice>}
                </div>
              )}
              {Object.entries(problems).map(([p, v]) => (
                <div key={p} role="alert" className="space-y-2 empty:hidden">
                  {v.blocking.map((m, i) => (
                    <Notice key={`b${i}`} tone="destructive">{NETWORKS[p]?.label ?? p}: {m}</Notice>
                  ))}
                  {v.warnings.map((m, i) => (
                    <Notice key={`w${i}`} tone="warning">{NETWORKS[p]?.label ?? p}: {m}</Notice>
                  ))}
                </div>
              ))}
              <div>
                <MoreToggle open={showMediaUrl} controls="compose-media-url-options" onClick={() => setShowMediaUrl(!showMediaUrl)}>Paste a media URL</MoreToggle>
                <Collapse id="compose-media-url-options" open={showMediaUrl} clipClassName="-mx-1 -mb-1 px-1 pb-1">
                  <div className="pt-3">
                    <label htmlFor="compose-media-url" className="mb-2 block text-sm font-semibold text-foreground">Media URL</label>
                    <div className="flex items-center gap-2">
                      <Input id="compose-media-url" value={newMediaUrl} onChange={(e) => setNewMediaUrl(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && addMediaUrl()}
                        placeholder="https://example.com/image.jpg" className="min-w-0 flex-1" />
                      <Button variant="outline" onClick={addMediaUrl}>
                        <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />Add
                      </Button>
                    </div>
                  </div>
                </Collapse>
              </div>
            </div>
          </Panel>

          {/* Schedule mode */}
          <Panel step={3} done={readyToSend} title="Schedule">
            <div className="space-y-5">
              <p className="text-sm text-muted-foreground">
                Use <span className="font-semibold text-foreground">Schedule post</span> below to pick a date and time. Its menu has Post now, Add to queue and Schedule recurring.
              </p>

              {approvalNotice(scheduleMode, approval.needs) && (
                <p role="status" className="rounded-lg bg-info-soft p-3 text-sm text-info">{approvalNotice(scheduleMode, approval.needs)}</p>
              )}
              {editingPost && editResetsApproval(editingPost) && (
                <Notice tone="warning">{RESET_NOTICE}</Notice>
              )}

              {scheduleMode === 'schedule' && (
                <div className="animate-fade-in space-y-4">
                  <div>
                    <label htmlFor="compose-schedule-at" className="mb-2 block text-sm font-semibold text-foreground">Date & time</label>
                    <input id="compose-schedule-at" type="datetime-local" value={scheduledAt} min={toLocalInputValue(new Date())} onChange={(e) => setScheduledAt(e.target.value)}
                      className={`h-11 w-full rounded-lg border border-input bg-background px-3 text-base text-foreground sm:text-sm ${FOCUS}`} />
                  </div>
                  <div className="space-y-3 rounded-lg bg-muted p-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_6rem]">
                      <div>
                        <p id="compose-repeat-label" className="mb-1.5 text-sm font-semibold text-foreground">Repeat</p>
                        <Select value={repeatFreq} onValueChange={(v) => setRepeatFreq(v as RepeatFreq)}>
                          <SelectTrigger className="h-11 bg-background" aria-labelledby="compose-repeat-label"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">Does not repeat</SelectItem>
                            <SelectItem value="daily">Daily</SelectItem>
                            <SelectItem value="weekly">Weekly</SelectItem>
                            <SelectItem value="monthly">Monthly</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      {repeatFreq !== 'none' && (
                        <div>
                          <label htmlFor="compose-repeat-interval" className="mb-1.5 block text-sm font-semibold text-foreground">Every</label>
                          <Input id="compose-repeat-interval" inputMode="numeric" value={repeatInterval} maxLength={2} className="bg-background"
                            onChange={(e) => setRepeatInterval(e.target.value.replace(/\D/g, ''))} />
                        </div>
                      )}
                    </div>
                    {repeatFreq !== 'none' && (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <p id="compose-repeat-end-label" className="mb-1.5 text-sm font-semibold text-foreground">Ends</p>
                          <Select value={repeatEnd} onValueChange={(v) => setRepeatEnd(v as RepeatEnd)}>
                            <SelectTrigger className="h-11 bg-background" aria-labelledby="compose-repeat-end-label"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="never">Never</SelectItem>
                              <SelectItem value="date">On a date</SelectItem>
                              <SelectItem value="count">After a number of posts</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        {repeatEnd === 'date' && (
                          <div>
                            <label htmlFor="compose-repeat-until" className="mb-1.5 block text-sm font-semibold text-foreground">Last date</label>
                            <input id="compose-repeat-until" type="date" value={repeatUntil} min={scheduledAt.slice(0, 10) || undefined} onChange={(e) => setRepeatUntil(e.target.value)}
                              className={`h-11 w-full rounded-lg border border-input bg-background px-3 text-base text-foreground sm:text-sm ${FOCUS}`} />
                          </div>
                        )}
                        {repeatEnd === 'count' && (
                          <div>
                            <label htmlFor="compose-repeat-count" className="mb-1.5 block text-sm font-semibold text-foreground">Number of posts (2 to 1000)</label>
                            <Input id="compose-repeat-count" inputMode="numeric" value={repeatCount} maxLength={4} className="bg-background"
                              onChange={(e) => setRepeatCount(e.target.value.replace(/\D/g, ''))} />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  {user && (
                    <PostingTimes
                      userId={user.id}
                      workspaceId={workspace?.id}
                      platform={primaryPlatform ?? 'general'}
                      platformLabel={NETWORKS[primaryPlatform]?.label ?? primaryPlatform ?? ''}
                    />
                  )}
                </div>
              )}

              <div>
                <MoreToggle open={showQueue} controls="compose-queue-times" onClick={() => setShowQueue(!showQueue)}>
                  Queue times
                </MoreToggle>
                <Collapse id="compose-queue-times" open={showQueue}>
                  <div className="mt-3 space-y-2 rounded-lg bg-muted p-4">
                    <p className="text-sm text-muted-foreground">The next free time each account gets when you choose Add to queue. Times come from its queue template.</p>
                    {selectedAccounts.length === 0 ? (
                      <p className="text-sm text-muted-foreground">Select accounts to see their times.</p>
                    ) : queueLoading ? (
                      <p role="status" className="text-sm text-muted-foreground">Loading times…</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {selectedAccounts.slice(0, 20).map((id) => {
                          const a = accounts.find((x) => x.id === id);
                          const r = queueSlots[id];
                          return (
                            <li key={id} className="flex items-center justify-between gap-3 text-sm">
                              <span className="flex min-w-0 items-center gap-2 text-foreground">
                                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: NETWORKS[a?.platform ?? '']?.color ?? FALLBACK_COLOR }} aria-hidden="true" />
                                <span className="truncate">{a?.account_display_name || a?.account_username || 'Account'}</span>
                              </span>
                              <span className={`shrink-0 text-xs font-medium ${r?.iso ? 'text-foreground' : 'text-warning'}`}>
                                {r?.iso ? slotLabel(r.iso, workspace?.timezone) : r?.error ?? NO_SLOT_TEXT}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {selectedAccounts.length > 20 && <p className="text-xs text-muted-foreground">Showing the first 20 accounts.</p>}
                    <p className="text-xs text-muted-foreground">
                      <Link href="/dashboard/setup/queue-templates" className="font-medium text-primary underline">Queue templates</Link>
                      {' · '}
                      <Link href="/dashboard/publish/queue" className="font-medium text-primary underline">Requeue an account</Link>
                    </p>
                  </div>
                </Collapse>
              </div>
            </div>
          </Panel>

          {/* Buttons: stay in reach while the form is scrolled */}
          <div className="sticky bottom-3 z-10 flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-float sm:flex-row sm:items-center sm:justify-between sm:px-6">
            {publishing ? (
              <p className="min-w-0 text-sm text-muted-foreground">Saving…</p>
            ) : blockedReason ? (
              <p id="compose-blocked-reason" className="min-w-0 text-sm text-muted-foreground">{blockedReason}</p>
            ) : (
              <p className="min-w-0 truncate text-sm font-medium text-foreground">{activePlatforms.map((p) => NETWORKS[p]?.label ?? p).join(', ')}</p>
            )}
            <div className="flex flex-col gap-2 sm:flex-row sm:shrink-0">
              {/* Save as draft */}
              <div className="flex">
                <Button variant="outline" size="lg" className="min-w-0 flex-1 rounded-r-none sm:flex-none" aria-describedby={blockedReason ? 'compose-blocked-reason' : undefined}
                  onClick={() => handlePublish('draft')} pending={publishing} disabled={noDraft}>
                  <Save className="mr-2 h-5 w-5" aria-hidden="true" />Save as draft
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="lg" className="-ml-px rounded-l-none px-3" aria-label="More ways to save" disabled={noDraft || publishing}>
                      <ChevronDown className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => handlePublish('draft')}>Save as draft</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => handlePublish('review')}>Save and share for review</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              {/* Schedule post */}
              <div className="flex">
                <Button size="lg" className="min-w-0 flex-1 rounded-r-none sm:min-w-[11rem]" aria-describedby={blockedReason ? 'compose-blocked-reason' : undefined}
                  onClick={clickSchedule} pending={publishing} disabled={noSend}>
                  <Calendar className="mr-2 h-5 w-5" aria-hidden="true" />{approval.needs ? 'Send for approval' : 'Schedule post'}
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="lg" className="rounded-l-none border-l border-primary-foreground/30 px-3" aria-label="More ways to post" disabled={noSend || publishing}>
                      <ChevronDown className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => handlePublish('now')}><SendIcon className="mr-2 h-4 w-4" aria-hidden="true" />Post now</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => handlePublish('queue')}><AlignLeft className="mr-2 h-4 w-4" aria-hidden="true" />Add to queue</DropdownMenuItem>
                    <DropdownMenuItem onSelect={scheduleRecurring}><Repeat2 className="mr-2 h-4 w-4" aria-hidden="true" />Schedule recurring</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </div>
        </div>

        {/* ── Right: Preview, Comments, Accounts ── */}
        <div id="compose-side" className="min-w-0 scroll-mt-24 lg:sticky lg:top-[73px] lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
          <Card>
            <Tabs value={rightTab} onValueChange={(v) => setRightTab(v as 'preview' | 'comments' | 'accounts')} className="px-5 pt-5 sm:px-6">
              <TabsList aria-label="Side panel" className="w-full">
                <TabsTrigger value="preview" className="flex-1"><Eye className="mr-1.5 h-4 w-4" aria-hidden="true" />Preview</TabsTrigger>
                <TabsTrigger value="comments" className="flex-1"><MessageSquare className="mr-1.5 h-4 w-4" aria-hidden="true" />Comments</TabsTrigger>
                <TabsTrigger value="accounts" className="flex-1">
                  <Users className="mr-1.5 h-4 w-4" aria-hidden="true" />Accounts{selectedAccounts.length > 0 ? ` (${selectedAccounts.length})` : ''}
                </TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="px-5 pb-5 pt-4 sm:px-6 sm:pb-6">
              {rightTab === 'accounts' && (
                !dataLoaded ? (
                  <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-11 rounded-lg" />)}</div>
                ) : (
                  <AccountsPanel
                    workspaceId={workspace?.id}
                    groupsEnabled={dataLoaded && accounts.length > 0 && !!role && role !== 'client'}
                    accounts={panelAccounts}
                    selected={selectedAccounts}
                    onChange={(ids, touched) => {
                      const added = ids.find((id) => !selectedAccounts.includes(id)) ?? touched;
                      setSelectedAccounts(ids);
                      const target = accounts.find((x) => x.id === added) ?? accounts.find((x) => ids.includes(x.id));
                      if (target) setPreviewPlatform(target.platform);
                    }}
                  />
                )
              )}
              {rightTab === 'comments' && <PostCommentsPanel postId={editingPost?.id ?? null} />}
              {rightTab === 'preview' && (
                <>
                  <div className="-mx-1.5 mb-3 flex flex-wrap">
                    {(activePlatforms.length > 0 ? activePlatforms : ['instagram', 'twitter', 'linkedin']).map((p) => (
                      <button key={p} onClick={() => setPreviewPlatform(p)}
                        aria-label={`Preview ${NETWORKS[p]?.label ?? p}`} aria-pressed={previewPlatform === p} title={NETWORKS[p]?.label ?? p}
                        className="flex h-10 w-10 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                        <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-white ring-offset-2 ring-offset-card transition-shadow ${previewPlatform === p ? 'ring-2 ring-primary' : ''}`}
                          style={{ backgroundColor: NETWORKS[p]?.color ?? FALLBACK_COLOR }}>
                          <PlatformIcon platform={p} className="h-4 w-4" />
                        </span>
                      </button>
                    ))}
                  </div>
            <PlatformPreview
              platform={previewPlatform}
              content={textFor(previewPlatform)}
              mediaUrls={mediaUrls}
              accountName={previewAccount?.account_display_name ?? previewAccount?.account_username ?? 'Your Account'}
              linkUrl={linkUrl ? buildUtmUrl(linkUrl) : ''}
            />

            {/* Text length on each selected network */}
            {activePlatforms.length > 0 && (
              <div className="mt-6 animate-fade-in">
                <h3 className="mb-3 text-sm font-semibold text-foreground">Text length</h3>
                <div className="space-y-4">
                  {activePlatforms.map((p) => {
                    const { length, limit, over } = usageFor(p);
                    const pct = Math.min((length / limit) * 100, 100);
                    return (
                      <div key={p} className="space-y-2">
                        <div className="flex items-center justify-between gap-3 text-sm">
                          <span className="flex min-w-0 items-center gap-2 text-foreground">
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: NETWORKS[p]?.color }} aria-hidden="true" />
                            <span className="truncate">{NETWORKS[p]?.label}</span>
                          </span>
                          <span className={`shrink-0 text-xs font-medium tabular-nums ${over ? 'text-destructive' : 'text-muted-foreground'}`}>
                            {length}/{limit}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div className={`h-full w-full origin-left rounded-full transition-transform duration-250 ease-out-soft ${over ? 'bg-destructive' : pct > 80 ? 'bg-warning' : 'bg-success'}`}
                            style={{ transform: `scaleX(${pct / 100})` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
                </>
              )}
            </div>
          </Card>
        </div>
      </div>

      <ImageEditorDialog open={!!editing} onOpenChange={(o) => { if (!o) setEditing(null); }} source={editing?.source ?? null} onSave={saveEdited} />

      {/* Media library picker */}
      <Dialog open={showLibrary} onOpenChange={setShowLibrary}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>Choose from library</DialogTitle></DialogHeader>
          <LoadingSwap loading={libraryLoading} skeleton={
            <div className="grid grid-cols-2 gap-3 p-1 sm:grid-cols-4">
              {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="aspect-square rounded-lg" />)}
            </div>
          }>
          {() => libraryError ? (
            <div role="alert"><ErrorState title="Library unavailable" message={libraryError} /></div>
          ) : library.length === 0 ? (
            <EmptyState icon={ImageIcon} title="No images or videos in this workspace yet." />
          ) : (
            <div className="grid max-h-[55dvh] grid-cols-2 gap-3 overflow-y-auto p-1 sm:grid-cols-4">
              {library.map((item) => {
                const picked = mediaUrls.includes(item.file_url);
                return (
                  <button key={item.id} onClick={() => toggleLibraryItem(item)} aria-pressed={picked} title={item.name}
                    className={`relative overflow-hidden rounded-lg border-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${picked ? 'border-primary' : 'border-border hover:border-accent-foreground/40'}`}>
                    <div className="aspect-square bg-muted">
                      {item.file_type === 'video' ? (
                        <video src={item.file_url} muted preload="metadata" className="w-full h-full object-cover" />
                      ) : (
                        <img src={item.file_url} alt="" loading="lazy" className="w-full h-full object-cover" />
                      )}
                    </div>
                    <p className="truncate px-2.5 py-2 text-xs text-foreground">{item.name}</p>
                    {picked && <CheckCircle className="animate-pop absolute right-1.5 top-1.5 h-6 w-6 rounded-full bg-card text-primary" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          )}
          </LoadingSwap>
          <Button onClick={() => setShowLibrary(false)}>Done</Button>
        </DialogContent>
      </Dialog>

      {/* Templates drawer */}
      <Dialog open={showTemplates} onOpenChange={setShowTemplates}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>Post templates</DialogTitle></DialogHeader>
          {templates.length === 0 ? (
            <EmptyState icon={Layers} title="No templates yet" actionLabel="Create templates" actionHref="/dashboard/publish/templates" />
          ) : (
            <ul className="max-h-[55dvh] divide-y divide-border/70 overflow-y-auto">
              {templates.map((tmpl) => (
                <li key={tmpl.id} className="flex items-center gap-4 py-4 pr-1 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground">{tmpl.name}</p>
                    <p className="mt-0.5 truncate text-sm text-muted-foreground">{tmpl.content}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Badge variant="neutral" className="capitalize">{tmpl.template_type}</Badge>
                      {tmpl.platforms.slice(0, 2).map((p) => (
                        <Badge key={p} variant="neutral" className="capitalize">{p}</Badge>
                      ))}
                    </div>
                  </div>
                  <Button variant="outline" className="shrink-0" onClick={() => insertTemplate(tmpl)}>
                    Use
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
