// Report templates (T-421). Pure functions: the settings of the report builder in and out.
import type {
  AccountSelection, CustomSection, PerformanceReportData, PeriodInput, RelativePeriod, ReportFormat, ReportKind, ReportSettings,
// @ts-ignore -- the .ts ending lets Deno run the tests; the Next.js build resolves it as well
} from './performance-report.ts';
// @ts-ignore
import { CUSTOM_SECTIONS, RELATIVE_PERIODS, columnsFor, safeColor } from './performance-report.ts';

export const TEMPLATE_NAME_MAX = 100;

// What the builder opens with. Without `period` it uses the relative period of the settings.
export interface BuilderStart {
  key: string;
  name: string;
  settings: ReportSettings;
  period?: PeriodInput;
  autoRun?: boolean;
  notice?: string;
}

export interface BuiltInTemplate { id: string; name: string; description: string; settings: ReportSettings }

const ALL_ACCOUNTS: AccountSelection = { mode: 'all', platforms: [], groupIds: [], accountIds: [] };
const NO_BRANDING = { logo: '', color: '#DD0000', name: '', notes: '' };
const allColumns = (kind: ReportKind): string[] => columnsFor(kind).map((c: { id: string }) => c.id);

export const BUILT_IN_TEMPLATES: BuiltInTemplate[] = [
  {
    id: 'monthly-posts', name: 'Monthly post performance', description: 'Charts, top posts and a table of every post of last month.',
    settings: { kind: 'post', format: 'custom', columns: allColumns('post'), sections: [...CUSTOM_SECTIONS], accounts: ALL_ACCOUNTS, period: 'last_month', branding: NO_BRANDING },
  },
  {
    id: 'monthly-profiles', name: 'Monthly profile growth', description: 'Followers and engagement of each account for last month.',
    settings: { kind: 'profile', format: 'custom', columns: allColumns('profile'), sections: ['summary', 'accounts', 'table'], accounts: ALL_ACCOUNTS, period: 'last_month', branding: NO_BRANDING },
  },
  {
    id: 'weekly-table', name: 'Weekly post table', description: 'A plain table of the posts of last week, ready for CSV.',
    settings: {
      kind: 'post', format: 'tabular', columns: ['date', 'platform', 'account', 'text', 'likes', 'comments', 'shares', 'views', 'engagement'],
      sections: ['table'], accounts: ALL_ACCOUNTS, period: 'last_week', branding: NO_BRANDING,
    },
  },
];

function strings(v: unknown): string[] {
  return Array.isArray(v) ? Array.from(new Set(v.filter((x): x is string => typeof x === 'string'))) : [];
}
function text(v: unknown, max: number): string { return typeof v === 'string' ? v.slice(0, max) : ''; }

// Reads settings from the database. Unknown values are dropped; null when it is no report at all.
export function parseSettings(raw: unknown): ReportSettings | null {
  const s = raw as Record<string, unknown> | null;
  if (!s || typeof s !== 'object' || (s.kind !== 'post' && s.kind !== 'profile')) return null;
  const kind: ReportKind = s.kind;
  const format: ReportFormat = s.format === 'custom' ? 'custom' : 'tabular';
  const known = allColumns(kind);
  const columns = strings(s.columns).filter((c) => known.includes(c));
  const a = (s.accounts ?? {}) as Record<string, unknown>;
  const mode = (['all', 'platform', 'groups', 'accounts'] as const).find((m) => m === a.mode);
  if (!mode) return null; // never widen an unreadable selection to all accounts
  const b = (s.branding ?? {}) as Record<string, unknown>;
  return {
    kind,
    format,
    columns: columns.length ? columns : known,
    sections: strings(s.sections).filter((x): x is CustomSection => (CUSTOM_SECTIONS as readonly string[]).includes(x)),
    accounts: { mode, platforms: strings(a.platforms), groupIds: strings(a.groupIds), accountIds: strings(a.accountIds) },
    period: RELATIVE_PERIODS.some((p: { id: string }) => p.id === s.period) ? (s.period as RelativePeriod) : 'last_month',
    branding: { logo: text(b.logo, 1000), color: safeColor(text(b.color, 7)), name: text(b.name, 200), notes: text(b.notes, 2000) },
  };
}

// The relative period that is closest to the chosen dates, as a first choice when saving a template.
export function relativeFor(p: PeriodInput): RelativePeriod {
  if (p.kind === 'relative') return p.relative ?? 'last_month';
  if (p.kind === 'quarterly') return 'last_quarter';
  if (p.kind === 'yearly') return 'last_year';
  return p.kind === 'custom' ? 'last_30_days' : 'last_month';
}

// The settings of a saved report. Reports from before templates have no settings, so the accounts come from the rows.
export function startFromReport(id: string, name: string, data: PerformanceReportData): BuilderStart {
  const start = { key: `report:${id}`, name: copyName(name, []) };
  const dates: PeriodInput = { kind: 'custom', start: data.period.start, end: data.period.end };
  const saved = parseSettings(data.settings);
  if (saved) {
    const p = data.period_input;
    // "Last month" of an old report was another month, so its own dates are used.
    return { ...start, settings: saved, period: p && p.kind !== 'relative' ? p : dates };
  }
  const all = data.scope === 'All accounts';
  const accountIds = all ? [] : Array.from(new Set(data.rows.map((r) => r.accountId)));
  const settings = parseSettings({
    kind: data.kind, format: data.format, columns: data.columns, sections: data.sections, branding: data.branding, period: 'last_month',
    accounts: { mode: all ? 'all' : 'accounts', platforms: [], groupIds: [], accountIds },
  }) as ReportSettings;
  return { ...start, settings, period: dates, notice: all ? undefined : 'This is an older report. Its accounts were read from its rows, so check them before you create the report.' };
}

// "Name (copy)", then "Name (copy 2)". At most 100 characters.
export function copyName(name: string, taken: string[]): string {
  const base = name.replace(/ \(copy(?: \d+)?\)$/, '');
  const used = new Set(taken.map((t) => t.toLowerCase()));
  for (let n = 1; ; n++) {
    const end = n === 1 ? ' (copy)' : ` (copy ${n})`;
    const out = base.slice(0, TEMPLATE_NAME_MAX - end.length) + end;
    if (!used.has(out.toLowerCase())) return out;
  }
}

// How many chosen accounts or groups this person cannot use. They are left out of the report.
export function missingChoices(sel: AccountSelection, accountIds: string[], groupIds: string[]): number {
  if (sel.mode === 'accounts') return sel.accountIds.filter((id) => !accountIds.includes(id)).length;
  if (sel.mode === 'groups') return sel.groupIds.filter((id) => !groupIds.includes(id)).length;
  return 0;
}

// A performance report is emailed for a closed calendar period, so daily and half-yearly are not offered.
export const CLOSED_PERIOD_TEXT: Record<string, string> = {
  weekly: 'Sent every Monday morning with the figures of the week before.',
  monthly: 'Sent on the first morning of each month with the figures of the month before.',
  quarterly: 'Sent on the first morning of each quarter with the figures of the quarter before.',
  yearly: 'Sent on the first morning of each year with the figures of the year before.',
};

// The link in a scheduled mail: ?schedule=<id>&from=YYYY-MM-DD&to=YYYY-MM-DD
export function parseReportLink(search: string): { scheduleId: string; from: string; to: string } | null {
  const q = new URLSearchParams(search);
  const scheduleId = q.get('schedule') ?? '', from = q.get('from') ?? '', to = q.get('to') ?? '';
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(scheduleId) || !day.test(from) || !day.test(to)) return null;
  return { scheduleId, from, to };
}
