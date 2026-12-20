'use client';

import { useEffect, useRef, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ux/skeleton';
import { Calendar, AlertCircle, Info, BarChart3, Eye, Heart, MessageCircle, Share2 } from 'lucide-react';
import { PLATFORM_META, formatMetric, getDateRangeLabel, type DateRange, type Platform } from '@/lib/analytics';
import { PLATFORM_PUBLISH_CONFIG } from '@/lib/publish';
import {
  METRIC_KEYS, lastMetricsSync, metricTotals, metricsSupported, missingMetricText,
  type MetricKey, type PostMetricsRow, type PostRow,
} from '@/lib/real-analytics';

export const DATE_RANGES: DateRange[] = [
  'today', 'yesterday', 'last_7', 'last_30', 'monthly', 'quarterly', 'half_yearly', 'yearly', 'custom',
];

export function platformLabel(p: string): string {
  return PLATFORM_META[p as Platform]?.label ?? PLATFORM_PUBLISH_CONFIG[p]?.label ?? p;
}

export function platformColor(p: string): string {
  return PLATFORM_META[p as Platform]?.color ?? PLATFORM_PUBLISH_CONFIG[p]?.color ?? 'hsl(var(--muted-foreground))';
}

// Shared chart styling: theme colours, readable ticks, quiet grid.
export const CHART_COLORS = [
  'hsl(var(--chart-1))', 'hsl(var(--chart-2))', 'hsl(var(--chart-3))',
  'hsl(var(--chart-4))', 'hsl(var(--chart-5))',
];
export const AXIS_TICK = { fontSize: 12, fill: 'hsl(var(--muted-foreground))' };
export const GRID_STROKE = 'hsl(var(--border))';
export const CURSOR_STYLE = { fill: 'hsl(var(--muted))', opacity: 0.6 };

export const ChartTip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-float">
      {label && <p className="mb-1.5 font-semibold text-foreground">{label}</p>}
      {payload.map((e: any, i: number) => (
        <p key={i} className="flex items-center gap-2 text-muted-foreground">
          <span className="h-2.5 w-2.5 flex-shrink-0 rounded-sm" style={{ backgroundColor: e.color ?? e.payload?.fill ?? 'hsl(var(--chart-1))' }} />
          <span>{e.name}</span>
          <span className="ml-auto pl-3 font-semibold tabular-nums text-foreground">{formatMetric(e.value)}</span>
        </p>
      ))}
    </div>
  );
};

// A small colour key for charts with more than one series.
export function ChartLegend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground" aria-label="Chart legend">
      {items.map((it) => (
        <li key={it.label} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: it.color }} />
          {it.label}
        </li>
      ))}
    </ul>
  );
}

// Charts draw in once, on the first load. Filters and refetches change the data without replaying it,
// and nothing moves when the visitor prefers reduced motion.
export function useChartMotion(ready: boolean) {
  const [on, setOn] = useState(
    () => typeof window === 'undefined' || !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const started = useRef(false);
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    setTimeout(() => setOn(false), 1200);
  }, [ready]);
  return { isAnimationActive: on, animationDuration: 600, animationEasing: 'ease-out' as const };
}

// Same rough size as a stats row plus a chart card, shown while the first load runs.
export function AnalyticsSkeleton({ stats = 4 }: { stats?: number }) {
  return (
    <div className="space-y-6" role="status" aria-label="Loading analytics">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {Array.from({ length: stats }).map((_, i) => (
          <div key={i} className="space-y-3 rounded-xl border border-border/70 bg-card p-5 shadow-card">
            <Skeleton className="h-9 w-9 rounded-lg" />
            <Skeleton className="h-6 w-20" />
            <Skeleton className="h-3 w-24" />
          </div>
        ))}
      </div>
      <div className="space-y-4 rounded-xl border border-border/70 bg-card p-6 shadow-card">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-56 w-full" />
      </div>
    </div>
  );
}

export function LoadingState() {
  return <AnalyticsSkeleton />;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center animate-fade-in">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-destructive-soft">
        <AlertCircle className="h-6 w-6 text-destructive" />
      </div>
      <h3 className="mb-1 text-base font-semibold text-foreground">Could not load analytics</h3>
      <p className="mb-4 max-w-sm text-sm text-muted-foreground">{message}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>
    </div>
  );
}

export function EmptyState({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center animate-fade-in">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-accent">
        <BarChart3 className="h-6 w-6 text-accent-foreground" />
      </div>
      <h3 className="mb-1 text-base font-semibold text-foreground">{title}</h3>
      <p className="max-w-sm text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

export function NotAvailableCard({ title = 'Not available yet', text, className = '' }: { title?: string; text?: string; className?: string }) {
  return (
    <Card className={`border-dashed shadow-none ${className}`}>
      <CardContent className="flex items-start gap-3 p-5">
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-muted">
          <Info className="h-5 w-5 text-muted-foreground" />
        </div>
        <div>
          <p className="text-sm font-semibold text-foreground">{title}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">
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
    <Card>
      <CardContent className="p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-lg font-semibold text-foreground">Engagement on published posts</p>
          <p className="text-sm text-muted-foreground">{updated ? `Last updated ${formatSyncTime(updated)}` : 'Not updated yet'}</p>
        </div>
        {failed ? (
          <p className="text-sm text-destructive">The figures from the networks could not be loaded. Reload the page to try again.</p>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {METRIC_KEYS.map((key) => {
              const { label, icon: Icon } = METRIC_META[key];
              const { total, known } = totals[key];
              return (
                <div key={key} className="rounded-lg bg-secondary p-4">
                  <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Icon className="h-4 w-4" />{label}</p>
                  {total === null ? (
                    <p className="mt-1 text-sm text-muted-foreground">
                      {platform === 'all' ? 'No figures yet' : missingMetricText(platform, key, updated !== null)}
                    </p>
                  ) : (
                    <>
                      <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{formatMetric(total)}</p>
                      <p className="text-xs text-muted-foreground">from {known} of {published} published {published === 1 ? 'post' : 'posts'}</p>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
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
    return <p className="mt-1.5 text-xs text-muted-foreground">Likes, comments, shares and views: not available from this network</p>;
  }
  if (!metrics?.synced_at) return <p className="mt-1.5 text-xs text-muted-foreground">Likes, comments, shares and views: not read yet</p>;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {METRIC_KEYS.map((key) => {
        const value = metrics[key];
        return (
          <span key={key}>
            {METRIC_META[key].label}:{' '}
            {value === null
              ? missingMetricText(post.platform, key, true).toLowerCase()
              : <span className="text-sm font-semibold text-foreground">{formatMetric(value)}</span>}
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
  const trigger = 'bg-card font-medium sm:w-[180px]';
  const dateInput = 'h-10 min-w-0 flex-1 rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

  return (
    <div className="w-full space-y-2 sm:w-auto">
      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
      <Select value={p.platform} onValueChange={p.onPlatform}>
        <SelectTrigger className={trigger} aria-label="Platform">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {['all', ...p.platforms].map((id) => (
            <SelectItem key={id} value={id}>
              <span className="flex items-center gap-2">
                {id !== 'all' && <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ backgroundColor: platformColor(id) }} />}
                {id === 'all' ? 'All platforms' : platformLabel(id)}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {!p.hideRange && (
          <Select value={p.range} onValueChange={(v) => p.onRange(v as DateRange)}>
            <SelectTrigger className={trigger} aria-label="Date range">
              <span className="flex items-center gap-2">
                <Calendar className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <SelectValue>{getDateRangeLabel(p.range)}</SelectValue>
              </span>
            </SelectTrigger>
            <SelectContent>
              {DATE_RANGES.map((r) => (
                <SelectItem key={r} value={r}>{getDateRangeLabel(r)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
      )}
      </div>
      {!p.hideRange && p.range === 'custom' && (
            <div className="flex items-center gap-2 sm:justify-end">
              <input type="date" value={p.customStart} onChange={(e) => p.onCustomStart(e.target.value)} className={dateInput} aria-label="Start date" />
              <span className="text-sm text-muted-foreground">to</span>
              <input type="date" value={p.customEnd} onChange={(e) => p.onCustomEnd(e.target.value)} className={dateInput} aria-label="End date" />
            </div>
      )}
    </div>
  );
}
