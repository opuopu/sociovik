import type { MetricTotal, PerformanceReportData } from './performance-report';

export const REPORT_TEXT_MAX = 12000;
const TOP_POSTS = 10;

const fig = (t: MetricTotal | undefined): string =>
  !t || t.total === null ? 'no figure' : String(t.total);

/** Compact plain text of the figures a report shows, for the summary request. Never longer than REPORT_TEXT_MAX. */
export function buildReportText(data: PerformanceReportData): string {
  const lines: string[] = [];
  lines.push(`Report: ${data.name || (data.kind === 'post' ? 'Post performance' : 'Profile performance')}`);
  lines.push(`Type: ${data.kind === 'post' ? 'Post performance' : 'Profile performance'}`);
  lines.push(`Period: ${data.period.label}`);
  lines.push(`Scope: ${data.scope}; accounts: ${data.accounts}`);

  if (data.kind === 'post') {
    const t = data.post_totals;
    lines.push(`Posts: ${t.posts}`);
    lines.push(`Likes: ${fig(t.likes)}; Comments: ${fig(t.comments)}; Shares: ${fig(t.shares)}; Views: ${fig(t.views)}; Engagement: ${fig(t.engagement)}`);
  } else if (data.profile_totals) {
    const p = data.profile_totals;
    lines.push(`Accounts: ${p.accounts}; posts: ${p.posts}`);
    lines.push(`Followers start: ${fig(p.followersStart)}; end: ${fig(p.followersEnd)}; change: ${fig(p.change)}`);
    lines.push(`Views: ${fig(p.views)}; Engagement: ${fig(p.engagement)}`);
  }

  const platforms = data.charts?.by_platform ?? [];
  if (platforms.length) {
    lines.push('Engagement by platform: ' + platforms.map((p) => `${p.label} ${p.value ?? 'n/a'}`).join(', '));
  }
  const accounts = data.charts?.by_account ?? [];
  if (accounts.length) {
    lines.push('Engagement by account: ' + accounts.slice(0, 15).map((a) => `${a.label} ${a.value ?? 'n/a'}`).join(', '));
  }
  const top = data.charts?.top_posts ?? [];
  if (top.length) {
    lines.push('Top posts by engagement:');
    top.slice(0, TOP_POSTS).forEach((p, i) => lines.push(`${i + 1}. ${(p.text || p.account || '').replace(/\s+/g, ' ').slice(0, 80)} - ${p.engagement ?? 'n/a'}`));
  }
  if (data.notes?.length) lines.push('Notes: ' + data.notes.join(' '));

  return lines.join('\n').slice(0, REPORT_TEXT_MAX);
}
