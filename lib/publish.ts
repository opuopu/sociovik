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
}

export interface SocialAccount {
  id: string;
  platform: string;
  account_username: string;
  account_display_name: string;
  account_avatar_url?: string;
  is_active: boolean;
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
  pinterest:       { label: 'Pinterest',        color: '#E60023', bg: '#fff1f2', maxChars: 500,  supportsImages: true,  supportsVideos: true,  supportsCarousel: false, supportsStories: false, supportsReels: false, supportsPolls: false },
  google_business: { label: 'Google Business',  color: '#4285F4', bg: '#eff6ff', maxChars: 1500, supportsImages: true,  supportsVideos: false, supportsCarousel: false, supportsStories: false, supportsReels: false, supportsPolls: false },
};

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

// ── AI Optimal Posting Times ──────────────────────────────────────────────────

export const OPTIMAL_TIMES: Record<string, { time: string; day: string; reason: string }> = {
  instagram:       { time: '19:00', day: 'Wednesday', reason: 'Peak engagement window for visual content' },
  facebook:        { time: '13:00', day: 'Thursday',  reason: 'Lunch-hour browsing peak' },
  twitter:         { time: '09:00', day: 'Tuesday',   reason: 'Morning news consumption window' },
  linkedin:        { time: '08:30', day: 'Tuesday',   reason: 'Pre-work professional browsing' },
  youtube:         { time: '17:00', day: 'Saturday',  reason: 'Weekend leisure viewing peak' },
  tiktok:          { time: '21:00', day: 'Friday',    reason: 'Evening entertainment peak' },
  threads:         { time: '18:00', day: 'Wednesday', reason: 'After-work conversation window' },
  pinterest:       { time: '20:00', day: 'Saturday',  reason: 'Weekend discovery browsing' },
  google_business: { time: '10:00', day: 'Monday',    reason: 'Weekly business search peak' },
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
