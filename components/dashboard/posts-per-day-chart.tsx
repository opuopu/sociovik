'use client';

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AXIS_TICK, ChartLegend, ChartTip, CURSOR_STYLE, GRID_STROKE, useChartMotion } from '@/components/analytics/analytics-shared';
import { dayLabel, type DashboardPeriod, type DayFigures } from '@/lib/dashboard-stats';

// The colours of Published and Failed on the analytics page.
const DELIVERED = 'hsl(var(--chart-1))';
const FAILED = 'hsl(var(--chart-5))';

export default function PostsPerDayChart({ days, period, summary }: { days: DayFigures[]; period: DashboardPeriod; summary: string }) {
  const motion = useChartMotion(true);
  const data = days.map((d) => ({ ...d, label: dayLabel(d.day, period) }));
  return (
    <div role="img" aria-label={summary}>
      <ChartLegend items={[{ label: 'Delivered', color: DELIVERED }, { label: 'Failed', color: FAILED }]} />
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
          <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={16} />
          <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} width={32} />
          <Tooltip content={<ChartTip />} cursor={CURSOR_STYLE} />
          <Bar dataKey="delivered" stackId="s" fill={DELIVERED} name="Delivered" maxBarSize={40} {...motion} />
          <Bar dataKey="failed" stackId="s" fill={FAILED} name="Failed" maxBarSize={40} radius={[4, 4, 0, 0]} {...motion} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
