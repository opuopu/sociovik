'use client';

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AXIS_TICK, ChartLegend, ChartTip, CURSOR_STYLE, GRID_STROKE, useChartMotion } from '@/components/analytics/analytics-shared';
import { dayLabel, type DashboardPeriod } from '@/lib/dashboard-stats';

const NOW = 'hsl(var(--chart-1))';
const BEFORE = 'hsl(var(--chart-3))';

interface Point { day: string; total: number; before: number | null }

/** Posts sent per day. With "compare" the previous period is drawn on the same days. */
export default function TrendsChart({ points, period, compare, summary }: { points: Point[]; period: DashboardPeriod; compare: boolean; summary: string }) {
  const motion = useChartMotion(true);
  const data = points.map((p) => ({ ...p, label: dayLabel(p.day, period) }));
  const items = [{ label: 'This period', color: NOW }, ...(compare ? [{ label: 'Previous period', color: BEFORE }] : [])];
  return (
    <div role="img" aria-label={summary}>
      <ChartLegend items={items} />
      <ResponsiveContainer width="100%" height={240}>
        <LineChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
          <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={16} />
          <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} width={32} />
          <Tooltip content={<ChartTip />} cursor={CURSOR_STYLE} />
          {compare && <Line type="monotone" dataKey="before" name="Previous period" stroke={BEFORE} strokeWidth={2} strokeDasharray="5 4" dot={false} {...motion} />}
          <Line type="monotone" dataKey="total" name="This period" stroke={NOW} strokeWidth={2.5} dot={false} {...motion} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
