'use client';

import { useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { ArrowDown, ArrowUp, Download, Info, Printer, Sparkles } from 'lucide-react';
import { useAiAssist } from '@/components/ai/use-ai-assist';
import { buildReportText } from '@/lib/report-summary-text';
import { Button } from '@/components/ui/button';
import { AXIS_TICK, CHART_COLORS, ChartTip, CURSOR_STYLE, GRID_STROKE, platformLabel } from '@/components/analytics/analytics-shared';
import {
  columnsFor, csvFor, formatFigure, safeColor, safeHttpUrl, sortRows,
  type PerformanceReportData, type PostRow, type ProfileRow, type MetricTotal,
} from '@/lib/performance-report';

const SHOW_STEP = 100;

export function downloadCsv(csv: string, name: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name.replace(/[^\w.-]+/g, '_') || 'report'}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function cell(row: PostRow | ProfileRow, id: string): React.ReactNode {
  const v = (row as unknown as Record<string, unknown>)[id];
  if (id === 'platform' && typeof v === 'string') return platformLabel(v);
  if (id === 'date') return (row as PostRow).day ?? '\u2013';
  if (id === 'link') {
    const url = safeHttpUrl(typeof v === 'string' ? v : null);
    return url ? <a href={url} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">Open</a> : '\u2013';
  }
  if (typeof v === 'number') return formatFigure(v);
  if (v === null || v === undefined || v === '') return '\u2013';
  return String(v);
}

function Total({ label, t }: { label: string; t: MetricTotal }) {
  return (
    <div className="rounded-lg bg-secondary p-3">
      <p className="text-xl font-bold tabular-nums text-foreground">{formatFigure(t.total)}</p>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-xs text-muted-foreground">{t.known === 0 ? 'No figures' : `${t.known} with a figure`}</p>
    </div>
  );
}

function ChartCard({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <section className="rounded-xl border border-border p-4 sm:p-5">
      <h3 className="mb-3 text-base font-semibold text-foreground">{title}</h3>
      {children}
      {note && <p className="mt-2 text-xs text-muted-foreground">{note}</p>}
    </section>
  );
}

function BarCard({ title, data, color, horizontal, note }: {
  title: string; data: { label: string; value: number | null }[]; color: string; horizontal?: boolean; note?: string;
}) {
  const shown = data.filter((d) => d.value !== null);
  if (shown.length === 0) return <ChartCard title={title}><p className="text-sm text-muted-foreground">No figures to chart.</p></ChartCard>;
  const height = horizontal ? Math.max(160, shown.length * 32) : 220;
  return (
    <ChartCard title={title} note={note}>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={shown} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={horizontal} horizontal={!horizontal} />
          {horizontal ? (
            <>
              <XAxis type="number" tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} />
              <YAxis type="category" dataKey="label" width={110} tick={AXIS_TICK} axisLine={false} tickLine={false} />
            </>
          ) : (
            <>
              <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} interval="preserveStartEnd" />
              <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} />
            </>
          )}
          <Tooltip content={<ChartTip />} cursor={CURSOR_STYLE} />
          <Bar dataKey="value" name="Engagement" fill={color} radius={horizontal ? [0, 3, 3, 0] : [3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export interface PerformanceReportViewProps {
  data: PerformanceReportData;
  // Every row of a report just made. A saved report holds at most 1000.
  allRows?: (PostRow | ProfileRow)[];
}

export function PerformanceReportView({ data, allRows }: PerformanceReportViewProps) {
  const columnDefs = columnsFor(data.kind);
  const [columns, setColumns] = useState<string[]>(data.columns.length ? data.columns : columnDefs.map((c) => c.id));
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);
  const [shown, setShown] = useState(SHOW_STEP);
  const assist = useAiAssist('report_summary');
  const [summary, setSummary] = useState('');
  const summarise = async () => {
    const res = await assist.run({ prompt: buildReportText(data), context: 'Summarise this social media performance report for the account owner.' });
    if (res?.text) setSummary(res.text);
  };

  const rows = allRows ?? data.rows;
  // A printed report or PDF holds every row, not only the ones shown so far.
  useEffect(() => {
    let before = SHOW_STEP;
    const showAll = () => flushSync(() => setShown((n) => { before = n; return Number.MAX_SAFE_INTEGER; }));
    const restore = () => setShown(before);
    window.addEventListener('beforeprint', showAll);
    window.addEventListener('afterprint', restore);
    return () => {
      window.removeEventListener('beforeprint', showAll);
      window.removeEventListener('afterprint', restore);
    };
  }, []);
  const sorted = useMemo(() => (sort ? sortRows(rows, sort.key, sort.dir) : rows), [rows, sort]);
  const visibleCols = columnDefs.filter((c) => columns.includes(c.id));
  const color = safeColor(data.branding.color);
  const logo = safeHttpUrl(data.branding.logo);
  const custom = data.format === 'custom';
  const has = (s: string) => (data.sections as string[]).includes(s);
  const isPost = data.kind === 'post';
  const totals = data.post_totals;
  const pt = data.profile_totals;

  const toggleColumn = (id: string) =>
    setColumns((prev) => (prev.includes(id) ? (prev.length > 1 ? prev.filter((x) => x !== id) : prev) : [...prev, id]));
  const toggleSort = (key: string) =>
    setSort((s) => (s?.key === key ? (s.dir === 'asc' ? { key, dir: 'desc' } : null) : { key, dir: 'desc' }));

  const exportCsv = () => downloadCsv(csvFor(data.kind, sorted, columns), data.name || `${data.kind}-performance`);

  const table = (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2 print:hidden">
        <Button variant="outline" size="sm" onClick={exportCsv} disabled={rows.length === 0}>
          <Download className="mr-1.5 h-4 w-4" /> Download CSV
        </Button>
        <details className="relative">
          <summary className="inline-flex min-h-[36px] cursor-pointer list-none items-center rounded-md border border-input px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Columns ({visibleCols.length})
          </summary>
          <div className="absolute z-20 mt-1 w-56 rounded-lg border border-border bg-card p-2 shadow-float">
            {columnDefs.map((c) => (
              <label key={c.id} className="flex min-h-[40px] cursor-pointer items-center gap-2 rounded px-2 text-sm hover:bg-secondary">
                <input type="checkbox" checked={columns.includes(c.id)} onChange={() => toggleColumn(c.id)} className="h-4 w-4" />
                {c.label}
              </label>
            ))}
          </div>
        </details>
      </div>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {isPost ? 'No posts were published by these accounts in this period.' : 'No accounts match this selection.'}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border scrollbar-thin print:overflow-visible">
          <table className="w-full min-w-max text-left text-sm print:min-w-0 print:table-fixed print:text-[9px] print:[&_td]:break-words print:[&_td]:px-1 print:[&_th]:whitespace-normal print:[&_th]:px-1">
            <thead className="bg-secondary text-muted-foreground">
              <tr>
                {visibleCols.map((c) => {
                  const active = sort?.key === c.id;
                  return (
                    <th key={c.id} scope="col" aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                      className={`whitespace-nowrap px-3 py-0 font-semibold ${c.numeric ? 'text-right' : ''}`}>
                      <button type="button" onClick={() => toggleSort(c.id)}
                        className="inline-flex min-h-[40px] items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        {c.label}
                        {active && (sort!.dir === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />)}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {sorted.slice(0, shown).map((r, i) => (
                <tr key={i} className="border-t border-border">
                  {visibleCols.map((c) => (
                    <td key={c.id} className={`px-3 py-2 ${c.numeric ? 'text-right tabular-nums' : ''} ${c.id === 'text' ? 'max-w-xs truncate' : ''}`}
                      title={c.id === 'text' ? String((r as PostRow).text ?? '') : undefined}>
                      {cell(r, c.id)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sorted.length > shown && (
        <div className="mt-3 flex items-center justify-between gap-3 text-sm text-muted-foreground print:hidden">
          <span>Showing {shown} of {sorted.length}</span>
          <Button variant="outline" size="sm" onClick={() => setShown((n) => n + SHOW_STEP)}>Show more</Button>
        </div>
      )}
    </div>
  );

  return (
    <div id="report-preview" className="space-y-5 bg-card text-sm text-foreground">
      <header className="rounded-xl border border-border p-4 sm:p-5" style={custom ? { borderTop: `4px solid ${color}` } : undefined}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {custom && logo && <img src={logo} alt="Logo" className="mb-3 h-10 rounded" onError={(e) => (e.currentTarget.style.display = 'none')} />}
            {custom && data.branding.name && <p className="text-sm text-muted-foreground">{data.branding.name}</p>}
            <h2 className="text-xl font-bold text-foreground">{data.name || (isPost ? 'Post performance' : 'Profile performance')}</h2>
            <p className="mt-1 text-muted-foreground">
              {isPost ? 'Post performance' : 'Profile performance'} · {data.period.label} · {data.scope} · {data.accounts} account{data.accounts === 1 ? '' : 's'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button variant="outline" size="sm" pending={assist.loading} disabled={assist.loading} onClick={summarise}>
              <Sparkles className="mr-1.5 h-4 w-4" /> AI summary · {assist.cost} tokens
            </Button>
            {custom && (
              <Button variant="outline" size="sm" onClick={() => window.print()}>
                <Printer className="mr-1.5 h-4 w-4" /> Print / PDF
              </Button>
            )}
          </div>
        </div>
        {data.notes.map((n) => (
          <p key={n} className="mt-2 flex items-start gap-2 text-xs text-muted-foreground"><Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />{n}</p>
        ))}
        {data.rows_truncated && (
          <p className="mt-2 flex items-start gap-2 text-xs text-warning" role="status">
            <Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
            {allRows ? `The saved report holds the first ${data.rows.length} of ${data.rows_total} rows, with totals for all of them. This CSV has every row.`
              : `This saved report holds the first ${data.rows.length} of ${data.rows_total} rows. The totals cover all of them.`}
          </p>
        )}
      </header>

      {summary && (
        <section className="rounded-xl border border-border bg-secondary p-4 sm:p-5" aria-label="Summary">
          <h3 className="mb-2 text-base font-semibold text-foreground">Summary</h3>
          <p className="whitespace-pre-wrap text-foreground">{summary}</p>
        </section>
      )}

      {(!custom || has('summary')) && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-6">
          {isPost ? (
            <>
              <div className="rounded-lg bg-secondary p-3">
                <p className="text-xl font-bold tabular-nums text-foreground">{totals.posts}</p>
                <p className="text-sm text-muted-foreground">Posts</p>
              </div>
              <Total label="Likes" t={totals.likes} />
              <Total label="Comments" t={totals.comments} />
              <Total label="Shares" t={totals.shares} />
              <Total label="Views" t={totals.views} />
              <Total label="Engagement" t={totals.engagement} />
            </>
          ) : pt && (
            <>
              <div className="rounded-lg bg-secondary p-3">
                <p className="text-xl font-bold tabular-nums text-foreground">{pt.accounts}</p>
                <p className="text-sm text-muted-foreground">Accounts · {pt.posts} posts</p>
              </div>
              <Total label="Followers start" t={pt.followersStart} />
              <Total label="Followers end" t={pt.followersEnd} />
              <Total label="Change" t={pt.change} />
              <Total label="Views" t={pt.views} />
              <Total label="Engagement" t={pt.engagement} />
            </>
          )}
        </div>
      )}

      {custom && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {has('engagement_over_time') && (
            <BarCard title={data.period.bucket === 'day' ? 'Engagement by day' : 'Engagement by month'} data={data.charts.over_time} color={color}
              note="Posts are placed on the day they were published. Figures are totals at the last sync." />
          )}
          {has('platforms') && (
            <BarCard title="Engagement by platform" data={data.charts.by_platform.map((p) => ({ label: platformLabel(p.label), value: p.value }))} color={CHART_COLORS[1]} />
          )}
          {has('top_posts') && (
            <BarCard horizontal title="Top 10 posts by engagement"
              data={data.charts.top_posts.map((p, i) => ({ label: `${i + 1}. ${(p.text || p.account).slice(0, 18)}`, value: p.engagement }))} color={color} />
          )}
          {has('accounts') && (
            <BarCard horizontal title="Account comparison by engagement" data={data.charts.by_account.slice(0, 15)} color={CHART_COLORS[2]}
              note={data.charts.by_account.length > 15 ? `Showing 15 of ${data.charts.by_account.length} accounts.` : undefined} />
          )}
          {data.branding.notes.trim() && (
            <section className="rounded-xl border border-border p-4 sm:p-5 lg:col-span-2">
              <h3 className="mb-2 text-base font-semibold text-foreground">Notes</h3>
              <p className="whitespace-pre-wrap text-muted-foreground">{data.branding.notes}</p>
            </section>
          )}
        </div>
      )}

      {(!custom || has('table')) && (
        <section aria-label="Report table">{table}</section>
      )}
    </div>
  );
}
