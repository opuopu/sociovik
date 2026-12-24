// Publish Hub shared types, platform config, and status helpers.

export type PostStatus = 'draft' | 'scheduled' | 'queued' | 'publishing' | 'published' | 'failed' | 'cancelled' | 'pending_approval';
export type ContentType = 'post' | 'reel' | 'story' | 'carousel' | 'video' | 'image' | 'thread' | 'short' | 'pdf' | 'link' | 'poll';
export type TemplateType = 'post' | 'caption' | 'hashtag' | 'cta' | 'campaign';

export interface PublishingPost {
  id: string;
  title: string;
  content: string;
  platform: string;
  content_type?: ContentType;
  status: PostStatus;
  scheduled_at: string | null;
  published_at: string | null;
  external_permalink: string | null;
  error_message: string | null;
  media_urls?: string[] | null;
  link_url?: string | null;
  hashtags?: string[] | null;
  social_account_id: string | null;
  workspace_id?: string | null;
  user_id: string;
  created_at: string;
  retry_count?: number;
  approval_status?: 'none' | 'pending' | 'approved' | 'rejected' | null;
  approval_note?: string | null;
  recurrence?: { freq: 'daily' | 'weekly' | 'monthly'; interval: number; until?: string; count?: number; timezone?: string } | null;
  first_comment?: string | null;
  media_alt_texts?: string[] | null;
  video_thumbnail_url?: string | null;
  publish_extras?: {
    first_comment?: { status: string; error?: string };
    thumbnail?: { status: string; error?: string };
    recurrence?: { status: string; error?: string; next_post_id?: string };
  } | null;
}

export interface SocialAccount {
  id: string;
  platform: string;
  account_username: string;
  account_display_name: string;
  account_avatar_url?: string;
  is_active: boolean;
  connection_status?: string;
  workspace_id?: string;
  user_id: string;
}

export interface PostQueue {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  schedule_times: { day: string; time: string }[];
  platform: string | null;
  is_active: boolean;
  created_at: string;
}

export interface PostQueueItem {
  id: string;
  queue_id: string;
  workspace_id: string;
  post_id: string | null;
  content: string | null;
  platform: string | null;
  position: number;
  scheduled_for: string | null;
  status: string;
  created_at: string;
}

export interface PostTemplate {
  id: string;
  workspace_id: string;
  name: string;
  template_type: TemplateType;
  content: string;
  platforms: string[];
  tags: string[];
  use_count: number;
  is_active: boolean;
  created_at: string;
}

export interface PostCollection {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  post_ids: string[];
  cover_image: string | null;
  created_at: string;
}

export interface PostApproval {
  id: string;
  post_id: string;
  workspace_id: string;
  status: 'pending' | 'approved' | 'rejected' | 'changes_requested';
  requested_by: string;
  reviewed_by: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

// ── Platform Config ────────────────────────────────────────────────────────────

export const PLATFORM_PUBLISH_CONFIG: Record<string, {
  label: string; color: string; bg: string; maxChars: number;
  supportsImages: boolean; supportsVideos: boolean; supportsCarousel: boolean;
  supportsStories: boolean; supportsReels: boolean; supportsPolls: boolean;
}> = {
  instagram:       { label: 'Instagram',       color: '#E1306C', bg: '#fdf2f8', maxChars: 2200, supportsImages: true,  supportsVideos: true,  supportsCarousel: true,  supportsStories: true,  supportsReels: true,  supportsPolls: false },
  facebook:        { label: 'Facebook',         color: '#1877F2', bg: '#eff6ff', maxChars: 63206, supportsImages: true, supportsVideos: true,  supportsCarousel: true,  supportsStories: true,  supportsReels: false, supportsPolls: true },
  twitter:         { label: 'X (Twitter)',      color: '#14171A', bg: '#f9fafb', maxChars: 280,  supportsImages: true,  supportsVideos: true,  supportsCarousel: false, supportsStories: false, supportsReels: false, supportsPolls: true },
  linkedin:        { label: 'LinkedIn',         color: '#0A66C2', bg: '#eff6ff', maxChars: 3000, supportsImages: true,  supportsVideos: true,  supportsCarousel: true,  supportsStories: false, supportsReels: false, supportsPolls: true },
  youtube:         { label: 'YouTube',          color: '#FF0000', bg: '#fff1f2', maxChars: 5000, supportsImages: false, supportsVideos: true,  supportsCarousel: false, supportsStories: false, supportsReels: false, supportsPolls: false },
  tiktok:          { label: 'TikTok',           color: '#010101', bg: '#f9fafb', maxChars: 2200, supportsImages: false, supportsVideos: true,  supportsCarousel: false, supportsStories: false, supportsReels: true,  supportsPolls: false },
  threads:         { label: 'Threads',          color: '#000000', bg: '#f9fafb', maxChars: 500,  supportsImages: true,  supportsVideos: true,  supportsCarousel: false, supportsStories: false, supportsReels: false, supportsPolls: false },
  bluesky:         { label: 'Bluesky',          color: '#1185FE', bg: '#eff6ff', maxChars: 300,  supportsImages: true,  supportsVideos: true,  supportsCarousel: false, supportsStories: false, supportsReels: false, supportsPolls: false },
  tumblr:          { label: 'Tumblr',           color: '#001935', bg: '#f1f5f9', maxChars: 4096, supportsImages: true,  supportsVideos: true,  supportsCarousel: true,  supportsStories: false, supportsReels: false, supportsPolls: false },
  pinterest:       { label: 'Pinterest',       color: '#E60023', bg: '#fff1f2', maxChars: 800,  supportsImages: true,  supportsVideos: true,  supportsCarousel: false, supportsStories: false, supportsReels: false, supportsPolls: false },
  google_business: { label: 'Google Business',  color: '#4285F4', bg: '#eff6ff', maxChars: 1500, supportsImages: true,  supportsVideos: false, supportsCarousel: false, supportsStories: false, supportsReels: false, supportsPolls: false },
  telegram:        { label: 'Telegram',         color: '#229ED9', bg: '#f0f9ff', maxChars: 4096, supportsImages: true,  supportsVideos: true,  supportsCarousel: false, supportsStories: false, supportsReels: false, supportsPolls: true },
  whatsapp:        { label: 'WhatsApp',         color: '#25D366', bg: '#f0fdf4', maxChars: 4096, supportsImages: true,  supportsVideos: true,  supportsCarousel: false, supportsStories: false, supportsReels: false, supportsPolls: false },
};

// Platforms that cannot publish without media.
export const MEDIA_REQUIRED_PLATFORMS = ['instagram', 'youtube', 'pinterest', 'tiktok'];

// ── Local time helpers ─────────────────────────────────────────────────────────

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Format a Date as a `datetime-local` input value in LOCAL time. */
export function toLocalInputValue(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Convert a `datetime-local` value (local time) to a UTC ISO string. Returns null if invalid. */
export function localInputToUtcIso(value: string): string | null {
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

// ── Queue slot allocation ─────────────────────────────────────────────────────

const DAY_INDEX: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

/**
 * Next free slot from queue.schedule_times (day + HH:mm, interpreted in the browser's local timezone).
 * `taken` are ISO timestamps already used in this queue. Looks up to 8 weeks ahead.
 */
export function nextFreeSlot(scheduleTimes: { day: string; time: string }[], taken: string[], from: Date = new Date()): Date | null {
  if (!scheduleTimes?.length) return null;
  const takenMs = new Set(taken.map((t) => new Date(t).getTime()));
  const candidates: Date[] = [];
  for (let offset = 0; offset < 56; offset++) {
    const base = new Date(from);
    base.setDate(base.getDate() + offset);
    for (const st of scheduleTimes) {
      if (DAY_INDEX[st.day?.toLowerCase()] !== base.getDay()) continue;
      const [h, m] = (st.time ?? '').split(':').map((x) => parseInt(x, 10));
      if (isNaN(h) || isNaN(m)) continue;
      const slot = new Date(base);
      slot.setHours(h, m, 0, 0);
      if (slot.getTime() > from.getTime() + 60_000 && !takenMs.has(slot.getTime())) candidates.push(slot);
    }
    if (candidates.length) break;
  }
  candidates.sort((a, b) => a.getTime() - b.getTime());
  return candidates[0] ?? null;
}

// ── Status Config ──────────────────────────────────────────────────────────────

export const STATUS_CONFIG: Record<PostStatus, { label: string; bg: string; text: string; border: string }> = {
  draft:            { label: 'Draft',            bg: 'bg-gray-100',    text: 'text-gray-600',  border: 'border-gray-200' },
  scheduled:        { label: 'Scheduled',         bg: 'bg-blue-50',     text: 'text-blue-700',  border: 'border-blue-100' },
  queued:           { label: 'Queued',            bg: 'bg-amber-50',    text: 'text-amber-700', border: 'border-amber-100' },
  publishing:       { label: 'Publishing',        bg: 'bg-yellow-50',   text: 'text-yellow-700', border: 'border-yellow-100' },
  published:        { label: 'Published',         bg: 'bg-green-50',    text: 'text-green-700', border: 'border-green-100' },
  failed:           { label: 'Failed',            bg: 'bg-red-50',      text: 'text-red-700',   border: 'border-red-100' },
  cancelled:        { label: 'Cancelled',         bg: 'bg-gray-100',    text: 'text-gray-500',  border: 'border-gray-200' },
  pending_approval: { label: 'Pending Approval',  bg: 'bg-purple-50',   text: 'text-purple-700', border: 'border-purple-100' },
};

export const CONTENT_TYPES: { value: ContentType; label: string }[] = [
  { value: 'post',     label: 'Post' },
  { value: 'image',    label: 'Image' },
  { value: 'video',    label: 'Video' },
  { value: 'reel',     label: 'Reel' },
  { value: 'story',    label: 'Story' },
  { value: 'carousel', label: 'Carousel' },
  { value: 'short',    label: 'Short' },
  { value: 'thread',   label: 'Thread' },
  { value: 'pdf',      label: 'PDF' },
  { value: 'link',     label: 'Link Post' },
  { value: 'poll',     label: 'Poll' },
];

export const QUEUE_PRESETS = [
  { name: 'Morning Queue',    description: 'Posts published at 8-10 AM',   times: [{ day: 'mon', time: '09:00' }, { day: 'wed', time: '09:00' }, { day: 'fri', time: '09:00' }] },
  { name: 'Evening Queue',    description: 'Posts published at 6-8 PM',    times: [{ day: 'tue', time: '19:00' }, { day: 'thu', time: '19:00' }, { day: 'sat', time: '19:00' }] },
  { name: 'Weekend Queue',    description: 'Saturday and Sunday posts',     times: [{ day: 'sat', time: '11:00' }, { day: 'sun', time: '11:00' }] },
  { name: 'Evergreen Queue',  description: 'Evergreen content recycling',   times: [{ day: 'mon', time: '10:00' }, { day: 'thu', time: '15:00' }, { day: 'sun', time: '14:00' }] },
];

// ── Text limits ───────────────────────────────────────────────────────────────

/** Post text as it is stored and sent: the caption with the hashtags below it. */
export function buildPostText(caption: string, hashtags: string): string {
  const tags = hashtags.trim();
  return tags ? `${caption}\n\n${tags}` : caption;
}

/** A network's own caption when custom captions are on and one was written, else the main text. */
export function captionFor(platform: string, content: string, custom: Record<string, string>, useCustom: boolean): string {
  return useCustom ? (custom[platform] ?? content) : content;
}

/** Caption boxes show for two or more networks, and for one that still has its own caption. */
export function showCaptionBoxes(active: string[], custom: Record<string, string>): boolean {
  return active.length > 1 || active.some((p) => custom[p] !== undefined);
}

export interface TextUsage {
  length: number;
  limit: number;
  over: boolean;
}

/**
 * Length and limit of `text` on one network. The server cuts the caption of a Telegram
 * media post at 1024. LinkedIn escapes are not counted here, see textWarning.
 */
export function textUsage(platform: string, text: string, hasMedia = false): TextUsage {
  const length = text.length;
  const limit = platform === 'telegram' && hasMedia ? 1024 : PLATFORM_PUBLISH_CONFIG[platform]?.maxChars ?? 3000;
  return { length, limit, over: length > limit };
}

/** Why `text` may not be sent to one network, or null when it fits. Longer text would be cut. */
export function textLimitProblem(platform: string, text: string, hasMedia = false): string | null {
  const { length, limit, over } = textUsage(platform, text, hasMedia);
  if (!over) return null;
  const label = PLATFORM_PUBLISH_CONFIG[platform]?.label ?? platform;
  return `${label} allows ${limit} characters. This text has ${length}, so remove at least ${length - limit}.`;
}

/**
 * Text that may still be sent, but could be refused. The server puts a backslash before each
 * reserved character on LinkedIn (supabase/functions/_shared/publisher.ts), which makes it longer.
 */
export function textWarning(platform: string, text: string): string | null {
  if (platform !== 'linkedin') return null;
  const { limit, over } = textUsage(platform, text);
  const sent = text.replace(/[\\|{}@\[\]()<>*_~]/g, '\\$&').length;
  if (over || sent <= limit) return null;
  return `LinkedIn may refuse this text. Symbols such as ( ) @ _ and * are sent as two characters, which makes it ${sent} of ${limit}.`;
}

/** Message for a post that worked on some accounts and failed on others. `failures` hold "name: reason". */
export function partialResult(when: string, worked: string[], failures: string[]): { title: string; description: string } {
  return {
    title: `${when}: ${worked.length} of ${worked.length + failures.length} accounts`,
    description: `Worked: ${worked.join(', ')}. Failed: ${failures.join('; ')}`,
  };
}

// ── Calendar range ────────────────────────────────────────────────────────────

/**
 * Local dates shown by the calendar: one week (from Sunday) or one month.
 * `from` is included and `to` is not.
 */
export function calendarRange(input: {
  view: 'month' | 'week' | 'list';
  year: number;
  month: number;
  today: Date;
  weekOffset: number;
}): { from: Date; to: Date } {
  const { view, year, month, today, weekOffset } = input;
  if (view !== 'week') return { from: new Date(year, month, 1), to: new Date(year, month + 1, 1) };
  const sunday = today.getDate() - today.getDay() + weekOffset * 7;
  return {
    from: new Date(today.getFullYear(), today.getMonth(), sunday),
    to: new Date(today.getFullYear(), today.getMonth(), sunday + 7),
  };
}
