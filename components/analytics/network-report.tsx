'use client';

import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { StatCard } from '@/components/ux/stat-card';
import { StatGrid } from '@/components/ux/stat-grid';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDown, ArrowUp, ArrowUpDown, ExternalLink } from 'lucide-react';
import { formatMetric } from '@/lib/analytics';
import { formatDate } from '@/lib/localisation';
import { useLocalisation } from '@/lib/use-localisation';
import type { DateWindow, PostMetricsRow, PostRow } from '@/lib/real-analytics';
import {
  accountPosts, dailyTrend, engagementOf, followerFigures, growthChart, mediansByType, changeLabel, popularHashtags,
  emptyReason, insightTotal, pageLikes, postKpis, postTable, publishingByType, reachByPost, sortPostTable, topAudience, topFans,
  type AudienceItem, type DailyKey, type FanItem, type FollowerPoint, type NetworkId, type NetworkInsights, type SortKey,
} from '@/lib/network-analytics';
import { AXIS_TICK, ChartLegend, ChartTip, CHART_COLORS, CURSOR_STYLE, GRID_STROKE, useChartMotion } from '@/components/analytics/analytics-shared';

const NO_DATA = 'No data available';
const NO_POSTS = 'No posts in this period';

export function Change({ current, previous }: { current: number | null; previous: number | null }) {
  const label = changeLabel(current, previous);
  if (label.kind === 'none') return <span>No change figure</span>;
  if (label.kind === 'new') return <span className="font-medium text-success">New</span>;
  const up = label.pct >= 0;
  return (
    <span className={`inline-flex items-center gap-1 font-medium ${up ? 'text-success' : 'text-destructive'}`}>
      {up ? <ArrowUp className="h-3 w-3" aria-hidden="true" /> : <ArrowDown className="h-3 w-3" aria-hidden="true" />}
      {up ? '+' : '-'}{Math.abs(label.pct)}%<span className="font-normal text-muted-foreground"> vs previous period</span>
    </span>
  );
}

const fmt = (v: number | null) => (v === null ? '–' : formatMetric(v));

function Section({ id, title, note, children }: { id: string; title: string; note?: string; children: React.ReactNode }) {
  return (
    <Card id={`section-${id}`} className="break-inside-avoid">
      <CardHeader className="pb-2"><CardTitle>{title}</CardTitle></CardHeader>
      <CardContent>
        {children}
        {note && <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{note}</p>}
      </CardContent>
    </Card>
  );
}

const Empty = ({ text = NO_DATA }: { text?: string }) => <p className="py-6 text-center text-sm text-muted-foreground">{text}</p>;

interface Props {
  posts: PostRow[];
  metrics: Map<string, PostMetricsRow>;
  accountId: string;
  followers: FollowerPoint[];
  followersFailed: boolean;
  current: DateWindow;
  previous: DateWindow;
  hidden: string[];
  network: NetworkId;
  /** Reach, audience and fans (ADR-033). Empty figures carry their reason in `gaps`. */
  insights: NetworkInsights;
  insightsLoading: boolean;
  insightsFailed: boolean;
}

const LOAD_FAILED = 'Could not be loaded. Reload the page to try again.';
const FAN_ROLES: { role: FanItem['role']; metric: string; title: string }[] = [
  { role: 'liker', metric: 'likers', title: 'Likers' },
  { role: 'commenter', metric: 'commenters', title: 'Commenters' },
  { role: 'sharer', metric: 'sharers', title: 'Sharers' },
];

/** A ranked list with a bar per row, or the reason it is empty. */
function RankList({ title, rows, unit, reason }: { title: string; rows: { name: string; value: number }[]; unit: string; reason: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="min-w-0">
      <h3 className="mb-2 text-sm font-semibold text-foreground">{title}</h3>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">{reason}</p> : (
        <ol className="space-y-2">
          {rows.map((r, i) => (
            <li key={`${r.name}-${i}`} className="text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-foreground">{r.name}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{formatMetric(r.value)} {unit}</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-secondary" aria-hidden="true">
                <div className="h-1.5 rounded-full bg-primary" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function NetworkReport({
  posts, metrics, accountId, followers, followersFailed, current, previous, hidden, network, insights, insightsLoading, insightsFailed,
}: Props) {
  const motion = useChartMotion(true);
  const show = (id: string) => !hidden.includes(id);

  const cur = useMemo(() => accountPosts(posts, accountId, current), [posts, accountId, current]);
  const prev = useMemo(() => accountPosts(posts, accountId, previous), [posts, accountId, previous]);
  const k = useMemo(() => postKpis(cur, metrics), [cur, metrics]);
  const kp = useMemo(() => postKpis(prev, metrics), [prev, metrics]);
  const f = useMemo(() => followerFigures(followers, current), [followers, current]);
  const fp = useMemo(() => followerFigures(followers, previous), [followers, previous]);
  const growth = useMemo(() => growthChart(followers, current), [followers, current]);
  const viewsTrend = useMemo(() => dailyTrend(cur, metrics, current, (m) => m?.views ?? null), [cur, metrics, current]);
  const engTrend = useMemo(() => dailyTrend(cur, metrics, current, engagementOf), [cur, metrics, current]);
  const publishing = useMemo(() => publishingByType(cur, current), [cur, current]);
  const medians = useMemo(() => mediansByType(cur, metrics), [cur, metrics]);
  const tags = useMemo(() => popularHashtags(cur, metrics, 10), [cur, metrics]);

  // Why an extra figure is empty: still loading, failed, or the reason the sync wrote down.
  const why = (metric: string) => (insightsLoading ? 'Loading' : insightsFailed ? LOAD_FAILED : emptyReason(network, insights.gaps, metric));
  const daily = (key: DailyKey) => ({ now: insightTotal(insights.daily, key, current), before: insightTotal(insights.daily, key, previous) });
  const likes = useMemo(() => ({ now: pageLikes(insights.daily, current), before: pageLikes(insights.daily, previous) }), [insights, current, previous]);
  const plays = daily('video_plays');
  const reach = useMemo(() => reachByPost(insights.post_reach), [insights]);
  const audience = (kind: AudienceItem['kind']) => topAudience(insights.audience, kind, 10);
  const audienceUnit = insights.audience[0]?.unit ?? (network === 'youtube' ? 'views' : 'followers');

  // An empty figure says why: no posts, or the metric was never read.
  const noFigure = cur.length === 0 ? NO_POSTS : NO_DATA;

  const chartProps = { margin: { top: 4, right: 8, left: 0, bottom: 0 } };
  const xAxis = <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} minTickGap={24} />;
  const yAxis = <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} width={44} />;

  return (
    <div className="space-y-6">
      {show('profile') && (
        <section aria-label="Profile KPIs" id="section-profile">
          <StatGrid columns={4}>
            <StatCard label="Followers" value={fmt(f.followers)}
              hint={f.followers === null ? why('followers') : <Change current={f.followers} previous={fp.followers} />} />
            <StatCard label="New followers" value={f.gained === null ? '–' : (f.gained > 0 ? '+' : '') + formatMetric(f.gained)}
              hint={f.gained === null ? 'Needs follower counts on two days' : <Change current={f.gained} previous={fp.gained} />} />
            <StatCard label="Posts published" value={String(k.posts)} hint={<Change current={k.posts} previous={kp.posts} />} />
            <StatCard label="Post views" value={fmt(k.views)}
              hint={k.views === null ? noFigure : <Change current={k.views} previous={kp.views} />} />
            <StatCard label="Page likes (lifetime)" value={fmt(likes.now)}
              hint={likes.now === null ? why('page_likes') : <Change current={likes.now} previous={likes.before} />} />
            {([['Reach', 'reach'], ['Impressions', 'impressions'], [network === 'instagram' ? 'Profile views' : 'Page views', 'page_views']] as const).map(([label, key]) => {
              const v = daily(key);
              return <StatCard key={key} label={label} value={fmt(v.now)} hint={v.now === null ? why(key) : <Change current={v.now} previous={v.before} />} />;
            })}
          </StatGrid>
          {network === 'instagram' && (
            <p className="mt-2 text-xs text-muted-foreground">Instagram gives impressions and profile views one day at a time, so these two add up the days read so far.</p>
          )}
          {followersFailed && <p className="mt-2 text-sm text-destructive">The follower counts could not be loaded. Reload the page to try again.</p>}
        </section>
      )}

      {show('growth') && (
        <Section id="growth" title="Audience growth" note="One count per day, taken at the last sync of the day.">
          {growth.length === 0 ? <Empty /> : (
            <ResponsiveContainer width="100%" height={240}>
              <AreaChart data={growth} {...chartProps}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                {xAxis}
                <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} width={52} domain={['auto', 'auto']} />
                <Tooltip content={<ChartTip />} />
                <Area type="monotone" dataKey="followers" name="Followers" stroke={CHART_COLORS[0]} fill={CHART_COLORS[0]} fillOpacity={0.12} strokeWidth={2} {...motion} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </Section>
      )}

      {show('views') && (
        <Section id="views" title="Views trend" note="Views of the posts published on each day, as last read from the network.">
          {!viewsTrend ? <Empty /> : (
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={viewsTrend} {...chartProps}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                {xAxis}{yAxis}
                <Tooltip content={<ChartTip />} />
                <Line type="monotone" dataKey="value" name="Views" stroke={CHART_COLORS[1]} strokeWidth={2} dot={false} {...motion} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </Section>
      )}

      {show('geo') && (
        <Section id="geo" title="Top countries and cities"
          note={audienceUnit === 'views' ? 'Counted in views of the last 30 days.' : 'Counted in followers, as last read from the network.'}>
          <div className="grid gap-6 sm:grid-cols-2">
            {(['country', 'city'] as const).map((kind) => (
              <RankList key={kind} title={kind === 'country' ? 'Countries' : 'Cities'} unit={audienceUnit} reason={why(`audience_${kind}`)}
                rows={audience(kind).map((a) => ({ name: a.name, value: a.value }))} />
            ))}
          </div>
        </Section>
      )}

      {show('fans') && (
        <Section id="fans" title="Most active likers, commenters and sharers" note="Counted on the 15 newest posts of this account.">
          <div className="grid gap-6 sm:grid-cols-3">
            {FAN_ROLES.map((r) => (
              <RankList key={r.role} title={r.title} unit="" reason={why(r.metric)}
                rows={topFans(insights.fans, r.role, 10).map((f) => ({ name: f.name, value: f.interactions }))} />
            ))}
          </div>
        </Section>
      )}

      {show('post_kpis') && (
        <section aria-label="Post KPIs" id="section-post_kpis">
          <StatGrid columns={3}>
            {([
              ['Views', k.views, kp.views], ['Engagement', k.engagement, kp.engagement], ['Reactions', k.reactions, kp.reactions],
              ['Comments', k.comments, kp.comments], ['Shares', k.shares, kp.shares],
            ] as const).map(([label, v, p]) => (
              <StatCard key={label} label={label} value={fmt(v)} hint={v === null ? noFigure : <Change current={v} previous={p} />} />
            ))}
            <StatCard label="Video plays" value={fmt(plays.now)}
              hint={plays.now === null ? why('video_plays') : <Change current={plays.now} previous={plays.before} />} />
          </StatGrid>
        </section>
      )}

      {show('publishing') && (
        <Section id="publishing" title="Publishing trend by post type">
          {cur.length === 0 ? <Empty /> : (
            <>
              <ChartLegend items={publishing.types.map((t, i) => ({ label: t, color: CHART_COLORS[i % CHART_COLORS.length] }))} />
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={publishing.rows} {...chartProps}>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                  {xAxis}{yAxis}
                  <Tooltip content={<ChartTip />} cursor={CURSOR_STYLE} />
                  {publishing.types.map((t, i) => (
                    <Bar key={t} dataKey={t} name={t} stackId="types" fill={CHART_COLORS[i % CHART_COLORS.length]} {...motion} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </>
          )}
        </Section>
      )}

      {show('by_type') && (
        <Section id="by_type" title="Median views and engagement by type"
          note="Engagement is likes, comments and shares.">
          {medians.every((m) => m.medianViews === null && m.medianEngagement === null) ? <Empty /> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-left text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr><th className="py-2 pr-3 font-medium">Type</th><th className="px-3 py-2 text-right font-medium">Posts</th>
                    <th className="px-3 py-2 text-right font-medium">Median views</th><th className="py-2 pl-3 text-right font-medium">Median engagement</th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {medians.map((m) => (
                    <tr key={m.type}>
                      <td className="py-2.5 pr-3 font-medium capitalize text-foreground">{m.type}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{m.posts}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmt(m.medianViews)}</td>
                      <td className="py-2.5 pl-3 text-right tabular-nums">{fmt(m.medianEngagement)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      )}

      {show('engagement') && (
        <Section id="engagement" title="Engagement trend" note="Likes, comments and shares of the posts published on each day.">
          {!engTrend ? <Empty /> : (
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={engTrend} {...chartProps}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                {xAxis}{yAxis}
                <Tooltip content={<ChartTip />} />
                <Line type="monotone" dataKey="value" name="Engagement" stroke={CHART_COLORS[2]} strokeWidth={2} dot={false} {...motion} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </Section>
      )}

      {show('table') && <PostTable posts={cur} metrics={metrics} reach={reach} reachReason={why('post_reach')} />}

      {show('hashtags') && (
        <Section id="hashtags" title="Popular hashtags">
          {tags.length === 0 ? <Empty text="No hashtags used in this period" /> : (
            <ol className="divide-y divide-border">
              {tags.map((t, i) => (
                <li key={t.tag} className="flex items-center gap-3 py-2.5 text-sm">
                  <span className="w-5 font-semibold text-muted-foreground">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">{t.tag}</span>
                  <span className="text-muted-foreground">{t.posts} {t.posts === 1 ? 'post' : 'posts'}</span>
                  <span className="w-28 text-right tabular-nums text-muted-foreground">{t.engagement === null ? 'No engagement data' : `${formatMetric(t.engagement)} engagement`}</span>
                </li>
              ))}
            </ol>
          )}
        </Section>
      )}
    </div>
  );
}

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: 'published', label: 'Published' }, { key: 'views', label: 'Views' }, { key: 'reach', label: 'Reach' }, { key: 'engagement', label: 'Engagement' },
  { key: 'likes', label: 'Reactions' }, { key: 'comments', label: 'Comments' }, { key: 'shares', label: 'Shares' },
];
const PAGE_SIZE = 20;

function PostTable({ posts, metrics, reach, reachReason }: {
  posts: PostRow[]; metrics: Map<string, PostMetricsRow>; reach: Map<string, number | null>; reachReason: string;
}) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'published', dir: 'desc' });
  const [shown, setShown] = useState(PAGE_SIZE);
  const loc = useLocalisation();
  const rows = useMemo(() => sortPostTable(postTable(posts, metrics, reach), sort.key, sort.dir), [posts, metrics, reach, sort]);
  const noReach = rows.length > 0 && rows.every((r) => r.reach === null);
  // A printed page or PDF holds every row.
  useEffect(() => {
    const all = () => setShown(Infinity);
    const reset = () => setShown(PAGE_SIZE);
    window.addEventListener('beforeprint', all);
    window.addEventListener('afterprint', reset);
    return () => { window.removeEventListener('beforeprint', all); window.removeEventListener('afterprint', reset); };
  }, []);
  const press = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }));

  return (
    <Section id="table" title="Post performance">
      {rows.length === 0 ? <Empty /> : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm print:min-w-0 print:text-[10px]">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Post</th>
                  {COLUMNS.map((c) => {
                    const active = sort.key === c.key;
                    return (
                      <th key={c.key} scope="col" aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className="px-2 py-2 text-right font-medium">
                        <button type="button" onClick={() => press(c.key)}
                          className="inline-flex items-center gap-1 rounded px-1 py-0.5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          {c.label}
                          {active ? (sort.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-50" />}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.slice(0, shown).map((r) => (
                  <tr key={r.id}>
                    <td className="max-w-[260px] py-2.5 pr-3">
                      <p className="truncate font-medium text-foreground">{r.title}</p>
                      <p className="flex items-center gap-2 text-xs capitalize text-muted-foreground">
                        {r.type}
                        {r.permalink && (
                          <a href={r.permalink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 normal-case text-primary hover:underline print:hidden">
                            View <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                      </p>
                    </td>
                    <td className="px-2 py-2.5 text-right text-xs text-muted-foreground">{formatDate(r.publishedAt, loc)}</td>
                    {([r.views, r.reach, r.engagement, r.likes, r.comments, r.shares] as (number | null)[]).map((v, i) => (
                      <td key={i} className="px-2 py-2.5 text-right tabular-nums">{fmt(v)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {noReach && <p className="mt-3 text-xs text-muted-foreground">Reach per post: {reachReason}</p>}
          {rows.length > shown && (
            <button type="button" onClick={() => setShown((n) => n + PAGE_SIZE)}
              className="mt-3 text-sm font-medium text-primary hover:underline print:hidden">
              Show more ({rows.length - shown} left)
            </button>
          )}
        </>
      )}
    </Section>
  );
}
