// Analytics module: types, demo data generator, and chart helpers.
// Demo data is seeded deterministically by workspace ID so charts are
// consistent across reloads until real API data is connected.

export type DateRange =
  | 'today' | 'yesterday' | 'last_7' | 'last_30'
  | 'monthly' | 'quarterly' | 'half_yearly' | 'yearly' | 'custom';

export type Platform =
  | 'instagram' | 'facebook' | 'twitter' | 'linkedin'
  | 'youtube' | 'tiktok' | 'threads' | 'pinterest' | 'google_business';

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

// Deterministic pseudo-random based on seed string
function seededRand(seed: string, index: number): number {
  let hash = 0;
  const str = seed + String(index);
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) / 2147483647;
}

function sr(seed: string, idx: number, min: number, max: number): number {
  return Math.floor(seededRand(seed, idx) * (max - min + 1)) + min;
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

export function generateKPIs(workspaceId: string, platform: Platform, range: DateRange): KPIMetrics {
  const s = workspaceId + platform;
  const multiplier = getDateRangeDays(range) / 30;

  const followers    = sr(s, 1, 2000, 85000);
  const reach        = Math.floor(sr(s, 2, 5000, 120000) * multiplier);
  const impressions  = Math.floor(reach * sr(s, 3, 15, 35) / 10);
  const engagement   = Math.floor(reach * sr(s, 4, 2, 8) / 100);
  const likes        = Math.floor(engagement * sr(s, 5, 55, 70) / 100);
  const comments     = Math.floor(engagement * sr(s, 6, 8, 18) / 100);
  const shares       = Math.floor(engagement * sr(s, 7, 5, 15) / 100);
  const saves        = Math.floor(engagement * sr(s, 8, 3, 12) / 100);

  const topHashtagPool = ['#marketing', '#socialmedia', '#content', '#brand', '#growth',
    '#digital', '#creative', '#viral', '#trending', '#business'];

  return {
    followers,
    followersDelta:    sr(s, 10, 50, 1200),
    reach,
    reachDelta:        sr(s, 11, -5, 28),
    impressions,
    impressionsDelta:  sr(s, 12, -3, 35),
    profileVisits:     Math.floor(reach * sr(s, 13, 5, 15) / 100),
    profileVisitsDelta: sr(s, 14, -8, 22),
    engagement,
    engagementRate:    parseFloat((sr(s, 15, 18, 72) / 10).toFixed(2)),
    engagementDelta:   sr(s, 16, -4, 18),
    likes, comments, shares, saves,
    videoViews:        platform === 'youtube' || platform === 'tiktok' ? Math.floor(reach * sr(s, 17, 8, 22) / 10) : Math.floor(reach * sr(s, 17, 2, 6) / 10),
    watchTime:         sr(s, 18, 500, 8000),
    clicks:            Math.floor(reach * sr(s, 19, 2, 8) / 100),
    ctr:               parseFloat((sr(s, 20, 8, 45) / 10).toFixed(2)),
    websiteClicks:     sr(s, 21, 50, 2000),
    leads:             sr(s, 22, 5, 200),
    conversions:       sr(s, 23, 2, 80),
    postsPublished:    Math.floor(sr(s, 24, 3, 28) * multiplier),
    audienceGrowth:    sr(s, 25, 80, 3500),
    bestPostingHour:   sr(s, 26, 8, 21),
    bestPostingDay:    ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'][sr(s, 27, 0, 6)],
    bestPlatform:      platform,
    topHashtags: topHashtagPool.slice(0, 5).map((tag, i) => ({
      tag, count: sr(s + tag, i, 50, 800),
    })).sort((a, b) => b.count - a.count),
  };
}

export function generateTimeSeries(workspaceId: string, platform: Platform, range: DateRange): TimeSeriesPoint[] {
  const days = Math.min(getDateRangeDays(range), 90);
  const s = workspaceId + platform;
  const points: TimeSeriesPoint[] = [];
  let followers = sr(s, 0, 5000, 50000);

  for (let i = days - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const dateStr = d.toISOString().split('T')[0];
    const label = days <= 14
      ? d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' })
      : days <= 60
        ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
        : d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });

    const seed = s + i;
    const dailyGrowth = sr(seed, 1, -20, 120);
    followers = Math.max(1000, followers + dailyGrowth);

    points.push({
      date: dateStr,
      label,
      followers,
      reach:         sr(seed, 2, 400, 8000),
      impressions:   sr(seed, 3, 1000, 22000),
      engagement:    sr(seed, 4, 80, 1800),
      likes:         sr(seed, 5, 60, 1200),
      comments:      sr(seed, 6, 5, 120),
      shares:        sr(seed, 7, 3, 80),
      videoViews:    sr(seed, 8, 200, 6000),
      clicks:        sr(seed, 9, 20, 500),
      postsPublished: Math.random() > 0.6 ? sr(seed, 10, 1, 3) : 0,
    });
  }

  // Aggregate if yearly — bucket by week
  if (days > 60) {
    const buckets: Record<string, TimeSeriesPoint> = {};
    points.forEach((p) => {
      const weekStart = new Date(p.date);
      weekStart.setDate(weekStart.getDate() - weekStart.getDay());
      const key = weekStart.toISOString().split('T')[0];
      if (!buckets[key]) {
        buckets[key] = { ...p, date: key, label: weekStart.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) };
      } else {
        const b = buckets[key];
        b.followers = p.followers;
        b.reach = (b.reach ?? 0) + (p.reach ?? 0);
        b.impressions = (b.impressions ?? 0) + (p.impressions ?? 0);
        b.engagement = (b.engagement ?? 0) + (p.engagement ?? 0);
        b.likes = (b.likes ?? 0) + (p.likes ?? 0);
        b.comments = (b.comments ?? 0) + (p.comments ?? 0);
        b.shares = (b.shares ?? 0) + (p.shares ?? 0);
        b.videoViews = (b.videoViews ?? 0) + (p.videoViews ?? 0);
        b.postsPublished = (b.postsPublished ?? 0) + (p.postsPublished ?? 0);
      }
    });
    return Object.values(buckets).slice(-26);
  }

  return points;
}

export function generatePostMetrics(workspaceId: string, platform: Platform, count = 20): PostMetric[] {
  const s = workspaceId + platform;
  const postTypes: PostMetric['postType'][] = ['post', 'reel', 'story', 'carousel', 'video', 'image', 'thread'];
  const captions = [
    'Behind the scenes at our latest campaign launch 🚀',
    'Excited to share our new product line with you all!',
    'The secret to consistent growth? Show up every day.',
    'Our team\'s top tips for social media success 💡',
    '5 strategies that doubled our engagement this month',
    'Client spotlight: How we helped grow their brand',
    'New tutorial: Creating content that converts',
    'Thank you for 10K followers! Here\'s what\'s next...',
    'Monday motivation from our CEO 💪',
    'This post got 3x our average reach — here\'s why',
    'Q&A session recap: your top questions answered',
    'Case study: From 0 to 50K followers in 6 months',
    'The content calendar template we use every week',
    'Why authenticity beats perfection every time',
    'Monthly performance recap — big wins this month!',
  ];
  const insights = [
    'Posted during peak engagement hours (7-9 PM)',
    'Strong emotional hook in the first line drove saves',
    'Carousel format boosted swipe-through rate by 4x',
    'Hashtag strategy aligned with trending topics',
    'Video length under 30s maximized completion rate',
    'CTA drove 3x more profile visits than average',
    'Behind-the-scenes content outperforms polished ads',
    'Relatable tone generated high comment volume',
  ];

  return Array.from({ length: count }, (_, i) => {
    const seed = s + i;
    const reach = sr(seed, 1, 200, 15000);
    const engagement = Math.floor(reach * sr(seed, 2, 1, 12) / 100);
    const aiScore = parseFloat((sr(seed, 8, 40, 98) / 10).toFixed(1));

    return {
      id: `post_${i}`,
      platform,
      postType: postTypes[sr(seed, 9, 0, postTypes.length - 1)],
      caption: captions[sr(seed, 10, 0, captions.length - 1)],
      thumbnail: '',
      publishedAt: new Date(Date.now() - sr(seed, 11, 0, 30) * 86400000).toISOString(),
      reach,
      impressions: Math.floor(reach * sr(seed, 12, 12, 28) / 10),
      likes:    Math.floor(engagement * sr(seed, 3, 55, 70) / 100),
      comments: Math.floor(engagement * sr(seed, 4, 8, 18) / 100),
      shares:   Math.floor(engagement * sr(seed, 5, 5, 15) / 100),
      saves:    Math.floor(engagement * sr(seed, 6, 3, 12) / 100),
      videoViews: Math.floor(reach * sr(seed, 13, 3, 20) / 10),
      engagement,
      engagementRate: parseFloat((engagement / Math.max(reach, 1) * 100).toFixed(2)),
      aiScore,
      aiInsight: insights[sr(seed, 14, 0, insights.length - 1)],
      hashtags: ['#marketing', '#content', '#social'][sr(seed, 15, 0, 2)] ? ['#marketing', '#growth'] : ['#brand', '#content'],
    };
  }).sort((a, b) => b.engagement - a.engagement);
}

export function generateAudienceDemographics(workspaceId: string, platform: Platform): AudienceDemographics {
  const s = workspaceId + platform;
  return {
    ageDistribution: [
      { group: '13-17', pct: sr(s, 1, 2, 8) },
      { group: '18-24', pct: sr(s, 2, 18, 34) },
      { group: '25-34', pct: sr(s, 3, 28, 42) },
      { group: '35-44', pct: sr(s, 4, 12, 22) },
      { group: '45-54', pct: sr(s, 5, 5, 14) },
      { group: '55+',   pct: sr(s, 6, 2, 8) },
    ],
    genderSplit: {
      female: sr(s, 7, 38, 62),
      male:   sr(s, 8, 35, 58),
      other:  sr(s, 9, 1, 5),
    },
    topCountries: [
      { country: 'India',          pct: sr(s, 10, 20, 45) },
      { country: 'United States',  pct: sr(s, 11, 10, 25) },
      { country: 'United Kingdom', pct: sr(s, 12, 5, 15) },
      { country: 'UAE',            pct: sr(s, 13, 3, 12) },
      { country: 'Australia',      pct: sr(s, 14, 2, 8) },
    ],
    topCities: [
      { city: 'Mumbai',    pct: sr(s, 15, 8, 20) },
      { city: 'Bangalore', pct: sr(s, 16, 6, 16) },
      { city: 'Delhi',     pct: sr(s, 17, 5, 14) },
      { city: 'New York',  pct: sr(s, 18, 4, 12) },
      { city: 'London',    pct: sr(s, 19, 3, 10) },
    ],
    topLanguages: [
      { lang: 'English', pct: sr(s, 20, 55, 80) },
      { lang: 'Hindi',   pct: sr(s, 21, 10, 30) },
      { lang: 'Spanish', pct: sr(s, 22, 3, 10) },
    ],
    deviceSplit: {
      mobile:  sr(s, 23, 65, 85),
      desktop: sr(s, 24, 10, 25),
      tablet:  sr(s, 25, 3, 10),
    },
    activeHours: Array.from({ length: 24 }, (_, h) => {
      const peak1 = Math.max(0, 100 - Math.abs(h - 9) * 12);
      const peak2 = Math.max(0, 100 - Math.abs(h - 20) * 10);
      return Math.floor(Math.max(peak1, peak2) * seededRand(s, h + 50) * 0.6 + sr(s, h + 100, 5, 25));
    }),
    activeDays: [75, 62, 70, 85, 90, 95, 88],
  };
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
