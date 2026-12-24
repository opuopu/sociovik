// Analytics module: shared types, platform labels and number formatters.
// It holds no data. Figures come from lib/real-analytics.ts.

export type DateRange =
  | 'today' | 'yesterday' | 'last_7' | 'last_30'
  | 'monthly' | 'quarterly' | 'half_yearly' | 'yearly' | 'custom';

export type Platform =
  | 'instagram' | 'facebook' | 'twitter' | 'linkedin'
  | 'youtube' | 'tiktok' | 'threads' | 'pinterest' | 'google_business' | 'bluesky' | 'tumblr';

export const PLATFORMS: Platform[] = [
  'instagram', 'facebook', 'twitter', 'linkedin',
  'youtube', 'tiktok', 'threads', 'pinterest', 'google_business',
];

export const PLATFORM_META: Record<Platform, { label: string; color: string; bg: string; textColor: string }> = {
  instagram:       { label: 'Instagram',       color: '#E1306C', bg: '#fdf2f8', textColor: '#9d174d' },
  facebook:        { label: 'Facebook',         color: '#1877F2', bg: '#eff6ff', textColor: '#1d4ed8' },
  twitter:         { label: 'X (Twitter)',      color: '#14171A', bg: '#f9fafb', textColor: '#374151' },
  linkedin:        { label: 'LinkedIn',         color: '#0A66C2', bg: '#eff6ff', textColor: '#1e40af' },
  youtube:         { label: 'YouTube',          color: '#FF0000', bg: '#fff1f2', textColor: '#be123c' },
  tiktok:          { label: 'TikTok',           color: '#010101', bg: '#f9fafb', textColor: '#111827' },
  threads:         { label: 'Threads',          color: '#000000', bg: '#f9fafb', textColor: '#374151' },
  pinterest:       { label: 'Pinterest',        color: '#E60023', bg: '#fff1f2', textColor: '#be123c' },
  google_business: { label: 'Google Business', color: '#4285F4', bg: '#eff6ff', textColor: '#1d4ed8' },
  bluesky:         { label: 'Bluesky',          color: '#1185FE', bg: '#eff6ff', textColor: '#1d4ed8' },
  tumblr:          { label: 'Tumblr',           color: '#001935', bg: '#f1f5f9', textColor: '#0f172a' },
};

export interface KPIMetrics {
  followers: number;
  followersDelta: number;
  reach: number;
  reachDelta: number;
  impressions: number;
  impressionsDelta: number;
  profileVisits: number;
  profileVisitsDelta: number;
  engagement: number;
  engagementRate: number;
  engagementDelta: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  videoViews: number;
  watchTime: number;
  clicks: number;
  ctr: number;
  websiteClicks: number;
  leads: number;
  conversions: number;
  postsPublished: number;
  audienceGrowth: number;
  bestPostingHour: number;
  bestPostingDay: string;
  bestPlatform: Platform;
  topHashtags: { tag: string; count: number }[];
}

export interface TimeSeriesPoint {
  date: string;
  label: string;
  followers?: number;
  reach?: number;
  impressions?: number;
  engagement?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  videoViews?: number;
  clicks?: number;
  postsPublished?: number;
}

export interface PostMetric {
  id: string;
  platform: Platform;
  postType: 'post' | 'reel' | 'story' | 'carousel' | 'video' | 'image' | 'thread';
  caption: string;
  thumbnail: string;
  publishedAt: string;
  reach: number;
  impressions: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  videoViews: number;
  engagement: number;
  engagementRate: number;
  aiScore: number;
  aiInsight: string;
  hashtags: string[];
}

export interface AudienceDemographics {
  ageDistribution: { group: string; pct: number }[];
  genderSplit: { female: number; male: number; other: number };
  topCountries: { country: string; pct: number }[];
  topCities: { city: string; pct: number }[];
  topLanguages: { lang: string; pct: number }[];
  deviceSplit: { mobile: number; desktop: number; tablet: number };
  activeHours: number[];
  activeDays: number[];
}

export function getDateRangeDays(range: DateRange): number {
  switch (range) {
    case 'today':       return 1;
    case 'yesterday':   return 1;
    case 'last_7':      return 7;
    case 'last_30':     return 30;
    case 'monthly':     return 30;
    case 'quarterly':   return 90;
    case 'half_yearly': return 180;
    case 'yearly':      return 365;
    default:            return 30;
  }
}

export function getDateRangeLabel(range: DateRange): string {
  const labels: Record<DateRange, string> = {
    today: 'Today', yesterday: 'Yesterday', last_7: 'Last 7 Days',
    last_30: 'Last 30 Days', monthly: 'This Month', quarterly: 'This Quarter',
    half_yearly: 'Last 6 Months', yearly: 'This Year', custom: 'Custom',
  };
  return labels[range];
}

export function formatMetric(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000)     return `${(value / 1_000).toFixed(1)}K`;
  return value.toLocaleString();
}

export function deltaColor(delta: number): string {
  if (delta > 0) return 'text-green-600';
  if (delta < 0) return 'text-red-500';
  return 'text-gray-400';
}

export function deltaBg(delta: number): string {
  if (delta > 0) return 'bg-green-50';
  if (delta < 0) return 'bg-red-50';
  return 'bg-gray-50';
}
