'use client';

import { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Calendar, ChevronDown, AlertCircle, Info, BarChart3, Eye, Heart, MessageCircle, Share2 } from 'lucide-react';
import { PLATFORM_META, formatMetric, getDateRangeLabel, type DateRange, type Platform } from '@/lib/analytics';
import {
  METRIC_KEYS, lastMetricsSync, metricTotals, metricsSupported, missingMetricText,
  type MetricKey, type PostMetricsRow, type PostRow,
} from '@/lib/real-analytics';

export const DATE_RANGES: DateRange[] = [
  'today', 'yesterday', 'last_7', 'last_30', 'monthly', 'quarterly', 'half_yearly', 'yearly', 'custom',
];

export function platformLabel(p: string): string {
  return PLATFORM_META[p as Platform]?.label ?? p;
}

export function platformColor(p: string): string {
  return PLATFORM_META[p as Platform]?.color ?? '#64748b';
}

export const ChartTip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-gray-100 rounded-xl px-3 py-2 shadow-lg text-xs">
      {label && <p className="text-gray-500 mb-1.5 font-medium">{label}</p>}
      {payload.map((e: any, i: number) => (
        <p key={i} className="font-semibold" style={{ color: e.color ?? e.payload?.fill ?? '#2563eb' }}>
          {formatMetric(e.value)} <span className="font-normal text-gray-400">{e.name}</span>
        </p>
      ))}
    </div>
  );
};

export function LoadingState() {
  return (
    <div className="flex justify-center py-16">
      <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="w-14 h-14 bg-red-50 rounded-2xl flex items-center justify-center mb-3">
        <AlertCircle className="w-7 h-7 text-red-400" />
      </div>
      <h3 className="text-sm font-semibold text-gray-900 mb-1">Could not load analytics</h3>
      <p className="text-xs text-gray-400 mb-4 max-w-sm">{message}</p>
      <Button variant="outline" size="sm" className="h-8 border-gray-200 text-xs" onClick={onRetry}>Try again</Button>
    </div>
  );
}

export function EmptyState({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="w-14 h-14 bg-blue-50 rounded-2xl flex items-center justify-center mb-3">
        <BarChart3 className="w-7 h-7 text-blue-300" />
      </div>
      <h3 className="text-sm font-semibold text-gray-900 mb-1">{title}</h3>
      <p className="text-xs text-gray-400 max-w-sm">{text}</p>
    </div>
  );
}

export function NotAvailableCard({ title = 'Not available yet', text, className = '' }: { title?: string; text?: string; className?: string }) {
  return (
    <Card className={`border-gray-100 shadow-none ${className}`}>
      <CardContent className="p-4 flex items-start gap-3">
        <div className="w-9 h-9 bg-gray-50 rounded-lg flex items-center justify-center flex-shrink-0">
          <Info className="w-4 h-4 text-gray-400" />
        </div>
        <div>
          <p className="text-sm font-semibold text-gray-900">{title}</p>
          <p className="text-xs text-gray-500 mt-0.5">
            {text ?? 'Not available yet: needs data from the social networks.'}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

const METRIC_META: Record<MetricKey, { label: string; icon: typeof Eye }> = {
  likes: { label: 'Likes', icon: Heart },
  comments: { label: 'Comments', icon: MessageCircle },
  shares: { label: 'Shares', icon: Share2 },
  views: { label: 'Views', icon: Eye },
};

export function formatSyncTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

// Totals of the published posts in view, with how many posts each total covers.
export function EngagementCard({ posts, metrics, failed, platform }: {
  posts: PostRow[]; metrics: Map<string, PostMetricsRow>; failed: boolean; platform: string;
}) {
  const published = posts.filter((p) => p.status === 'published').length;
  const totals = metricTotals(posts, metrics);
  const updated = lastMetricsSync(posts, metrics);
  return (
    <Card className="border-gray-100 shadow-none">
      <CardContent className="p-4">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
          <p className="text-sm font-semibold text-gray-900">Engagement on published posts</p>
          <p className="text-xs text-gray-400">{updated ? `Last updated ${formatSyncTime(updated)}` : 'Not updated yet'}</p>
        </div>
        {failed ? (
          <p className="text-xs text-red-600">The figures from the networks could not be loaded. Reload the page to try again.</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {METRIC_KEYS.map((key) => {
              const { label, icon: Icon } = METRIC_META[key];
              const { total, known } = totals[key];
              return (
                <div key={key}>
                  <p className="text-xs text-gray-500 flex items-center gap-1.5"><Icon className="w-3.5 h-3.5 text-gray-400" />{label}</p>
                  {total === null ? (
                    <p className="text-xs text-gray-400 mt-1">
                      {platform === 'all' ? 'No figures yet' : missingMetricText(platform, key, updated !== null)}
                    </p>
                  ) : (
                    <>
                      <p className="text-xl font-bold text-gray-900 mt-0.5">{formatMetric(total)}</p>
                      <p className="text-[10px] text-gray-400">from {known} of {published} published {published === 1 ? 'post' : 'posts'}</p>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <p className="text-[10px] text-gray-400 mt-3">
          Read from Facebook, Instagram and YouTube for posts of the last 30 days; older posts keep their last figures.
          Facebook likes include all reactions. Instagram views include promoted views and replays.
        </p>
      </CardContent>
    </Card>
  );
}

// The figures of one published post.
export function PostMetricsLine({ post, metrics }: { post: PostRow; metrics?: PostMetricsRow }) {
  if (post.status !== 'published') return null;
  if (!metricsSupported(post.platform)) {
    return <p className="text-[10px] text-gray-400 mt-1.5">Likes, comments, shares and views: not available from this network</p>;
  }
  if (!metrics?.synced_at) return <p className="text-[10px] text-gray-400 mt-1.5">Likes, comments, shares and views: not read yet</p>;
  return (
    <div className="flex items-center gap-x-3 gap-y-1 mt-1.5 flex-wrap text-[10px] text-gray-400">
      {METRIC_KEYS.map((key) => {
        const value = metrics[key];
        return (
          <span key={key}>
            {METRIC_META[key].label}:{' '}
            {value === null
              ? missingMetricText(post.platform, key, true).toLowerCase()
              : <span className="text-xs font-semibold text-gray-900">{formatMetric(value)}</span>}
          </span>
        );
      })}
      <span>Last updated {formatSyncTime(metrics.synced_at)}</span>
    </div>
  );
}

interface FilterProps {
  platforms: string[];
  platform: string;
  onPlatform: (p: string) => void;
  range: DateRange;
  onRange: (r: DateRange) => void;
  customStart: string;
  customEnd: string;
  onCustomStart: (v: string) => void;
  onCustomEnd: (v: string) => void;
  hideRange?: boolean;
}

export function AnalyticsFilters(p: FilterProps) {
  const [platformOpen, setPlatformOpen] = useState(false);
  const [rangeOpen, setRangeOpen] = useState(false);
  const btn = 'flex items-center gap-2 h-9 px-3 rounded-lg border border-gray-200 bg-white text-sm font-medium text-gray-700 hover:border-gray-300 transition-colors';
  const dateInput = 'h-9 px-2 rounded-lg border border-gray-200 bg-white text-sm text-gray-700';

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <div className="relative">
        <button onClick={() => { setPlatformOpen((o) => !o); setRangeOpen(false); }} className={btn}>
          {p.platform !== 'all' && <span className="w-2 h-2 rounded-full" style={{ backgroundColor: platformColor(p.platform) }} />}
          {p.platform === 'all' ? 'All platforms' : platformLabel(p.platform)}
          <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
        </button>
        {platformOpen && (
          <div className="absolute right-0 top-full mt-1 w-52 bg-white border border-gray-100 rounded-xl shadow-xl z-20 py-1.5">
            {['all', ...p.platforms].map((id) => (
              <button key={id} onClick={() => { p.onPlatform(id); setPlatformOpen(false); }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-gray-50 text-left ${p.platform === id ? 'text-blue-700 font-semibold' : 'text-gray-700'}`}>
                {id !== 'all' && <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: platformColor(id) }} />}
                {id === 'all' ? 'All platforms' : platformLabel(id)}
              </button>
            ))}
          </div>
        )}
      </div>

      {!p.hideRange && (
        <>
          <div className="relative">
            <button onClick={() => { setRangeOpen((o) => !o); setPlatformOpen(false); }} className={btn}>
              <Calendar className="w-3.5 h-3.5 text-gray-400" />
              {getDateRangeLabel(p.range)}
              <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
            </button>
            {rangeOpen && (
              <div className="absolute right-0 top-full mt-1 w-44 bg-white border border-gray-100 rounded-xl shadow-xl z-20 py-1.5">
                {DATE_RANGES.map((r) => (
                  <button key={r} onClick={() => { p.onRange(r); setRangeOpen(false); }}
                    className={`w-full px-3 py-2 text-sm text-left hover:bg-gray-50 ${p.range === r ? 'text-blue-700 font-semibold' : 'text-gray-700'}`}>
                    {getDateRangeLabel(r)}
                  </button>
                ))}
              </div>
            )}
          </div>
          {p.range === 'custom' && (
            <>
              <input type="date" value={p.customStart} onChange={(e) => p.onCustomStart(e.target.value)} className={dateInput} aria-label="Start date" />
              <span className="text-xs text-gray-400">to</span>
              <input type="date" value={p.customEnd} onChange={(e) => p.onCustomEnd(e.target.value)} className={dateInput} aria-label="End date" />
            </>
          )}
        </>
      )}
    </div>
  );
}
