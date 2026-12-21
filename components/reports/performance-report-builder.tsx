'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, BookmarkPlus, Check, Info, Save } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { listAccountGroups, type AccountGroup } from '@/lib/account-groups';
import { toDateInput } from '@/lib/real-analytics';
import {
  CUSTOM_SECTIONS, RELATIVE_PERIODS, buildPostRows, buildProfileRows, buildReportData, columnsFor, fetchAllPages, resolvePeriod, selectAccounts,
  type AccountSelection, type CustomSection, type PerformanceReportData, type PeriodInput, type PeriodKind, type PostRow, type ProfileRow,
  type RelativePeriod, type ReportAccountRow, type ReportFormat, type ReportKind, type ReportPostSource, type ReportSettings,
} from '@/lib/performance-report';
import { missingChoices, relativeFor, type BuilderStart } from '@/lib/report-templates';
import { SaveTemplateDialog } from '@/components/reports/report-templates';
import { AnalyticsSkeleton, platformLabel } from '@/components/analytics/analytics-shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PerformanceReportView } from '@/components/reports/performance-report-view';

const SECTION_LABELS: Record<CustomSection, string> = {
  summary: 'Summary figures',
  engagement_over_time: 'Engagement over time',
  platforms: 'Engagement by platform',
  top_posts: 'Top 10 posts',
  accounts: 'Account comparison',
  table: 'Table',
};

const MODES: { id: AccountSelection['mode']; label: string }[] = [
  { id: 'all', label: 'All accounts' },
  { id: 'platform', label: 'By platform' },
  { id: 'groups', label: 'By groups' },
  { id: 'accounts', label: 'Picked accounts' },
];

const inputCls = 'h-10 w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-foreground">{children}</label>;
}

function Choice({ options, value, onChange, label }: { options: { id: string; label: string }[]; value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)}
          className={`min-h-[40px] rounded-lg border px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            value === o.id ? 'border-primary bg-accent text-accent-foreground' : 'border-input text-muted-foreground hover:bg-secondary'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Check1({ checked, onChange, children }: { checked: boolean; onChange: () => void; children: React.ReactNode }) {
  return (
    <label className="flex min-h-[40px] cursor-pointer items-center gap-2 rounded px-2 text-sm hover:bg-secondary">
      <input type="checkbox" checked={checked} onChange={onChange} className="h-4 w-4" />
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </label>
  );
}

// The API returns at most 1000 rows at once, so the accounts are read in pages too.
function loadReportAccounts(workspaceId: string, startDay: string, endDay: string) {
  return fetchAllPages<ReportAccountRow>(async (offset, limit) => {
    const r = await supabase.rpc('report_accounts', { p_workspace_id: workspaceId, p_start: startDay, p_end: endDay })
      .range(offset, offset + limit - 1);
    return { data: (r.data ?? null) as ReportAccountRow[] | null, error: r.error ? { message: r.error.message } : null };
  });
}

function toggle<T>(list: T[], v: T): T[] { return list.includes(v) ? list.filter((x) => x !== v) : [...list, v]; }

export interface PerformanceReportBuilderProps {
  workspaceId: string;
  userId: string;
  canManage: boolean;
  onSaved: () => void;
  // Read once. Give the component a new key to open other settings.
  start?: BuilderStart | null;
  onTemplateSaved: () => void;
}

export function PerformanceReportBuilder({ workspaceId, userId, canManage, onSaved, start: opened, onTemplateSaved }: PerformanceReportBuilderProps) {
  const now = new Date();
  const [kind, setKind] = useState<ReportKind>(opened?.settings.kind ?? 'post');
  const [format, setFormat] = useState<ReportFormat>(opened?.settings.format ?? 'tabular');
  const [columns, setColumns] = useState<string[]>(() => opened?.settings.columns ?? columnsFor('post').map((c) => c.id));
  const openedPeriod: PeriodInput | null = opened ? (opened.period ?? { kind: 'relative', relative: opened.settings.period }) : null;
  const [periodKind, setPeriodKind] = useState<PeriodKind>(openedPeriod?.kind ?? 'monthly');
  const [relative, setRelative] = useState<RelativePeriod>(openedPeriod?.relative ?? opened?.settings.period ?? 'last_month');
  const [month, setMonth] = useState(() => openedPeriod?.month ?? toDateInput(now).slice(0, 7));
  const [quarter, setQuarter] = useState(() => openedPeriod?.quarter ?? Math.floor(now.getMonth() / 3) + 1);
  const [year, setYear] = useState(openedPeriod?.year ?? now.getFullYear());
  const [start, setStart] = useState(() => openedPeriod?.start ?? toDateInput(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29)));
  const [end, setEnd] = useState(() => openedPeriod?.end ?? toDateInput(now));
  const [sel, setSel] = useState<AccountSelection>(opened?.settings.accounts ?? { mode: 'all', platforms: [], groupIds: [], accountIds: [] });
  const [accountFilter, setAccountFilter] = useState('');
  const [name, setName] = useState(opened?.name ?? '');
  const [logo, setLogo] = useState(opened?.settings.branding.logo ?? '');
  const [color, setColor] = useState(opened?.settings.branding.color ?? '#2563eb');
  const [brandName, setBrandName] = useState(opened?.settings.branding.name ?? '');
  const [notes, setNotes] = useState(opened?.settings.branding.notes ?? '');
  const [sections, setSections] = useState<CustomSection[]>(() => opened?.settings.sections ?? [...CUSTOM_SECTIONS]);
  const [templateOpen, setTemplateOpen] = useState(false);

  // Accounts and groups to choose from.
  const [options, setOptions] = useState<{ accounts: ReportAccountRow[]; groups: AccountGroup[] } | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [optionsLoading, setOptionsLoading] = useState(true);

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ data: PerformanceReportData; allRows: (PostRow | ProfileRow)[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = useRef(0);

  const loadOptions = useCallback(async () => {
    setOptionsLoading(true);
    setOptionsError(null);
    const today = new Date();
    const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29);
    const [acc, grp] = await Promise.all([
      loadReportAccounts(workspaceId, toDateInput(from), toDateInput(today)),
      listAccountGroups(workspaceId),
    ]);
    if (!acc.ok) setOptionsError(acc.error);
    else {
      setOptions({ accounts: acc.rows, groups: grp.error ? [] : grp.groups });
      // Groups are optional; if only they fail the other choices still work.
      if (grp.error) setOptionsError(`Groups could not be loaded: ${grp.error}`);
    }
    setOptionsLoading(false);
  }, [workspaceId]);

  useEffect(() => { loadOptions(); }, [loadOptions]);

  const periodInput = useMemo<PeriodInput>(() => {
    if (periodKind === 'relative') return { kind: periodKind, relative };
    if (periodKind === 'monthly') return { kind: periodKind, month };
    if (periodKind === 'quarterly') return { kind: periodKind, quarter, year };
    if (periodKind === 'yearly') return { kind: periodKind, year };
    return { kind: periodKind, start, end };
  }, [periodKind, relative, month, quarter, year, start, end]);
  const period = useMemo(() => resolvePeriod(periodInput), [periodInput]);
  const settings: ReportSettings = {
    kind, format, columns, sections, accounts: sel, period: relativeFor(periodInput), branding: { logo, color, name: brandName.trim(), notes },
  };
  // A cloned report can be of a year that is not among the last six.
  const years = useMemo(() => Array.from(new Set([...Array.from({ length: 6 }, (_, i) => now.getFullYear() - i), year])).sort((a, b) => b - a), []); // eslint-disable-line react-hooks/exhaustive-deps

  const platforms = useMemo(() => Array.from(new Set((options?.accounts ?? []).map((a) => a.platform))).sort(), [options]);
  const visibleAccounts = useMemo(() => {
    const q = accountFilter.trim().toLowerCase();
    return (options?.accounts ?? []).filter((a) => !q || `${a.name ?? ''} ${a.username ?? ''} ${a.platform}`.toLowerCase().includes(q));
  }, [options, accountFilter]);

  const missing = options ? missingChoices(sel, options.accounts.map((a) => a.id), options.groups.map((g) => g.id)) : 0;
  const selectionReady =
    sel.mode === 'all' || (sel.mode === 'platform' && sel.platforms.length > 0) ||
    (sel.mode === 'groups' && sel.groupIds.length > 0) || (sel.mode === 'accounts' && sel.accountIds.length > 0);

  const scopeText = useCallback(() => {
    if (sel.mode === 'platform') return sel.platforms.map(platformLabel).join(', ');
    if (sel.mode === 'groups') return (options?.groups ?? []).filter((g) => sel.groupIds.includes(g.id)).map((g) => g.name).join(', ');
    if (sel.mode === 'accounts') return `${sel.accountIds.length} picked account${sel.accountIds.length === 1 ? '' : 's'}`;
    return 'All accounts';
  }, [sel, options]);

  const generate = async () => {
    if (!period || !selectionReady || columns.length === 0) return;
    const id = ++run.current;
    setRunning(true);
    setError(null);
    setResult(null);
    setSaveMsg(null);
    setProgress('Reading accounts');
    try {
      const accRes = await loadReportAccounts(workspaceId, period.startDay, period.endDay);
      if (id !== run.current) return;
      if (!accRes.ok) { setError(accRes.error); return; }
      const accounts = selectAccounts(accRes.rows, sel, options?.groups ?? []);
      if (accounts.length === 0) { setError('No accounts match this selection. Change the accounts and try again.'); return; }

      setProgress('Reading posts');
      const ids = accounts.map((a) => a.id);
      const paged = await fetchAllPages<ReportPostSource>(async (offset, limit) => {
        const r = await supabase.rpc('report_posts', {
          p_workspace_id: workspaceId, p_account_ids: ids, p_start: period.pStart, p_end: period.pEnd, p_limit: limit, p_offset: offset,
        });
        return { data: (r.data ?? null) as ReportPostSource[] | null, error: r.error ? { message: r.error.message } : null };
      }, (n) => { if (id === run.current) setProgress(`Read ${n.toLocaleString('en-IN')} posts`); });
      if (id !== run.current) return;
      if (!paged.ok) { setError(paged.error); return; }

      const posts = buildPostRows(paged.rows, accounts);
      const data = buildReportData({
        kind, format, name: name.trim(), period, scope: scopeText(), accounts, posts,
        columns, branding: settings.branding, sections,
      });
      data.settings = settings;
      data.period_input = periodInput;
      setResult({ data, allRows: kind === 'post' ? posts : buildProfileRows(accounts, posts) });
    } catch (e) {
      if (id === run.current) setError(e instanceof Error ? e.message : 'The report could not be made');
    } finally {
      if (id === run.current) { setRunning(false); setProgress(''); }
    }
  };

  // The link in a scheduled email opens the finished report.
  const autoRan = useRef(false);
  useEffect(() => {
    if (!opened?.autoRun || !options || autoRan.current) return;
    autoRan.current = true;
    generate();
  }, [options]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!result) return;
    if (!name.trim()) { setSaveMsg({ ok: false, text: 'Enter a report name before saving.' }); return; }
    setSaving(true);
    setSaveMsg(null);
    const data = { ...result.data, name: name.trim() };
    const { error: err } = await supabase.from('reports').insert({
      workspace_id: workspaceId,
      name: name.trim(),
      type: 'publishing',
      status: 'ready',
      data,
      period_start: data.period.start,
      period_end: data.period.end,
      created_by: userId,
    });
    setSaving(false);
    if (err) { setSaveMsg({ ok: false, text: `Could not save the report: ${err.message}` }); return; }
    setSaveMsg({ ok: true, text: result.data.rows_truncated ? `Report saved with the first ${result.data.rows.length} of ${result.data.rows_total} rows. The CSV below still has every row.` : 'Report saved.' });
    onSaved();
  };

  if (optionsLoading) return <AnalyticsSkeleton stats={3} />;

  if (!options) {
    return (
      <div role="alert" className="flex flex-col items-center py-14 text-center">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-destructive-soft"><AlertCircle className="h-6 w-6 text-destructive" /></div>
        <h3 className="mb-1 text-base font-semibold text-foreground">Performance reports are not available</h3>
        <p className="mb-4 max-w-sm text-sm text-muted-foreground">{optionsError}</p>
        <Button variant="outline" size="sm" onClick={loadOptions}>Try again</Button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
      <div className="space-y-5 lg:col-span-2">
        {opened?.notice && (
          <p role="status" className="flex items-start gap-2 rounded-lg bg-info-soft p-3 text-sm text-info"><Info className="mt-0.5 h-4 w-4 flex-shrink-0" />{opened.notice}</p>
        )}
        {optionsError && <p role="status" className="rounded-lg bg-warning-soft p-3 text-sm text-warning">{optionsError}</p>}
        <Card>
          <CardHeader className="border-b border-border px-5 py-4"><CardTitle>Report</CardTitle></CardHeader>
          <CardContent className="space-y-4 p-5">
            <div>
              <Label>What to report</Label>
              <Choice label="Report type" value={kind} onChange={(v) => { if (v !== kind) { setKind(v as ReportKind); setColumns(columnsFor(v as ReportKind).map((c) => c.id)); } }}
                options={[{ id: 'post', label: 'Post performance' }, { id: 'profile', label: 'Profile performance' }]} />
            </div>
            <div>
              <Label>Format</Label>
              <Choice label="Format" value={format} onChange={(v) => setFormat(v as ReportFormat)}
                options={[{ id: 'tabular', label: 'Tabular (table, CSV)' }, { id: 'custom', label: 'Custom (charts, PDF)' }]} />
            </div>
            <div>
              <Label htmlFor="pr-name">Report name (needed to save)</Label>
              <Input id="pr-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="December post performance" className="h-10" />
            </div>
            <fieldset>
              <legend className="mb-1 text-sm font-medium text-foreground">Figures and columns</legend>
              <div className="grid grid-cols-1 min-[360px]:grid-cols-2">
                {columnsFor(kind).map((c) => (
                  <Check1 key={c.id} checked={columns.includes(c.id)} onChange={() => setColumns(toggle(columns, c.id))}>{c.label}</Check1>
                ))}
              </div>
              {columns.length === 0 && <p className="px-2 text-sm text-destructive">Choose at least one.</p>}
            </fieldset>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b border-border px-5 py-4"><CardTitle>Period</CardTitle></CardHeader>
          <CardContent className="space-y-4 p-5">
            <Choice label="Period" value={periodKind} onChange={(v) => setPeriodKind(v as PeriodKind)}
              options={[{ id: 'relative', label: 'Recent' }, { id: 'monthly', label: 'Monthly' }, { id: 'quarterly', label: 'Quarterly' }, { id: 'yearly', label: 'Yearly' }, { id: 'custom', label: 'Custom dates' }]} />
            {periodKind === 'relative' && (
              <Select value={relative} onValueChange={(v) => setRelative(v as RelativePeriod)}>
                <SelectTrigger className="h-10" aria-label="Recent period"><SelectValue /></SelectTrigger>
                <SelectContent>{RELATIVE_PERIODS.map((p) => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}</SelectContent>
              </Select>
            )}
            {periodKind === 'monthly' && (
              <div><Label htmlFor="pr-month">Month</Label><input id="pr-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={inputCls} /></div>
            )}
            {periodKind === 'quarterly' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Quarter</Label>
                  <Select value={String(quarter)} onValueChange={(v) => setQuarter(Number(v))}>
                    <SelectTrigger className="h-10" aria-label="Quarter"><SelectValue /></SelectTrigger>
                    <SelectContent>{[1, 2, 3, 4].map((q) => <SelectItem key={q} value={String(q)}>Q{q}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Year</Label>
                  <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
                    <SelectTrigger className="h-10" aria-label="Year"><SelectValue /></SelectTrigger>
                    <SelectContent>{years.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
            )}
            {periodKind === 'yearly' && (
              <div>
                <Label>Year</Label>
                <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
                  <SelectTrigger className="h-10" aria-label="Year"><SelectValue /></SelectTrigger>
                  <SelectContent>{years.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
            {periodKind === 'custom' && (
              <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                <div><Label htmlFor="pr-start">From</Label><input id="pr-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} /></div>
                <div><Label htmlFor="pr-end">To</Label><input id="pr-end" type="date" value={end} onChange={(e) => setEnd(e.target.value)} className={inputCls} /></div>
              </div>
            )}
            {period
              ? <p className="text-xs text-muted-foreground">{period.startDay} to {period.endDay} ({period.days} day{period.days === 1 ? '' : 's'}), in your local time.</p>
              : <p role="alert" className="text-sm text-destructive">Choose a valid period. The end date cannot be before the start date.</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b border-border px-5 py-4"><CardTitle>Accounts</CardTitle></CardHeader>
          <CardContent className="space-y-3 p-5">
            <Choice label="Accounts" value={sel.mode} onChange={(v) => setSel({ ...sel, mode: v as AccountSelection['mode'] })} options={MODES} />
            {sel.mode === 'platform' && (
              <div className="space-y-1">
                {platforms.length === 0 && <p className="text-sm text-muted-foreground">No accounts to choose from.</p>}
                {platforms.map((p) => <Check1 key={p} checked={sel.platforms.includes(p)} onChange={() => setSel({ ...sel, platforms: toggle(sel.platforms, p) })}>{platformLabel(p)}</Check1>)}
              </div>
            )}
            {sel.mode === 'groups' && (
              <div className="space-y-1">
                {options.groups.length === 0 && <p className="text-sm text-muted-foreground">No groups yet. Make groups on the Accounts page.</p>}
                {options.groups.map((g) => (
                  <Check1 key={g.id} checked={sel.groupIds.includes(g.id)} onChange={() => setSel({ ...sel, groupIds: toggle(sel.groupIds, g.id) })}>
                    {g.name} <span className="text-muted-foreground">({g.accounts.length})</span>
                  </Check1>
                ))}
                {sel.groupIds.length > 1 && <p className="px-2 text-xs text-muted-foreground">An account in more than one group is counted once.</p>}
              </div>
            )}
            {sel.mode === 'accounts' && (
              <div>
                <Input value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)} placeholder="Search accounts" aria-label="Search accounts" className="mb-2 h-10" />
                <div className="max-h-56 space-y-1 overflow-y-auto scrollbar-thin">
                  {visibleAccounts.length === 0 && <p className="text-sm text-muted-foreground">No accounts found.</p>}
                  {visibleAccounts.map((a) => (
                    <Check1 key={a.id} checked={sel.accountIds.includes(a.id)} onChange={() => setSel({ ...sel, accountIds: toggle(sel.accountIds, a.id) })}>
                      {a.name || a.username || a.id} <span className="text-muted-foreground">· {platformLabel(a.platform)}</span>
                    </Check1>
                  ))}
                </div>
              </div>
            )}
            {missing > 0 && (
              <p role="status" className="text-sm text-warning">{missing} chosen {sel.mode === 'groups' ? 'group' : 'account'}{missing === 1 ? ' is' : 's are'} not available to you and will be left out.</p>
            )}
            {!selectionReady && <p className="text-sm text-muted-foreground">Choose at least one to continue.</p>}
          </CardContent>
        </Card>

        {format === 'custom' && (
          <Card>
            <CardHeader className="border-b border-border px-5 py-4"><CardTitle>Custom report</CardTitle></CardHeader>
            <CardContent className="space-y-3 p-5">
              <div><Label htmlFor="pr-brand">Name on the report</Label><Input id="pr-brand" value={brandName} onChange={(e) => setBrandName(e.target.value)} placeholder="Your agency or client" className="h-10" /></div>
              <div><Label htmlFor="pr-logo">Logo URL</Label><Input id="pr-logo" value={logo} onChange={(e) => setLogo(e.target.value)} placeholder="https://example.com/logo.png" className="h-10" />
                {logo.trim() && !/^https?:\/\//i.test(logo.trim()) && <p className="mt-1 text-xs text-destructive">Only http and https addresses are used. This logo will be left out.</p>}
              </div>
              <div>
                <Label htmlFor="pr-color">Colour</Label>
                <div className="flex items-center gap-2">
                  <input id="pr-color" type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-10 w-10 cursor-pointer rounded-lg border border-input" />
                  <span className="font-mono text-sm text-muted-foreground">{color}</span>
                </div>
              </div>
              <div><Label htmlFor="pr-notes">Notes</Label>
                <textarea id="pr-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={2000}
                  className="w-full resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
              </div>
              <fieldset>
                <legend className="mb-1 text-sm font-medium text-foreground">Sections</legend>
                {CUSTOM_SECTIONS.map((s) => (
                  <Check1 key={s} checked={sections.includes(s)} onChange={() => setSections(toggle(sections, s))}>{SECTION_LABELS[s]}</Check1>
                ))}
              </fieldset>
            </CardContent>
          </Card>
        )}

        <div className="flex flex-wrap gap-2">
          <Button className="h-11 flex-1" onClick={generate} pending={running} disabled={!period || !selectionReady || columns.length === 0}>
            Create report
          </Button>
          <Button variant="outline" className="h-11 flex-1" onClick={() => setTemplateOpen(true)} disabled={!selectionReady || columns.length === 0}>
            <BookmarkPlus className="mr-1.5 h-4 w-4" /> Save as template
          </Button>
        </div>
        {templateOpen && (
          <SaveTemplateDialog workspaceId={workspaceId} userId={userId} settings={settings} suggestedName={name}
            onClose={() => setTemplateOpen(false)} onSaved={() => { setTemplateOpen(false); onTemplateSaved(); }} />
        )}
      </div>

      <div className="space-y-4 lg:col-span-3">
        {running && <p role="status" aria-live="polite" className="rounded-lg bg-secondary p-3 text-sm text-muted-foreground">{progress || 'Working'}...</p>}
        {error && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            <span className="min-w-0 flex-1">{error}. No report was made.</span>
            <Button variant="outline" size="sm" onClick={generate}>Retry</Button>
          </div>
        )}
        {!running && !error && !result && (
          <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            Choose the report, period and accounts, then press Create report.
          </p>
        )}
        {result && !running && (
          <>
            {canManage && (
              <div className="flex flex-wrap items-center gap-3">
                <Button onClick={save} pending={saving}><Save className="mr-1.5 h-4 w-4" /> Save report</Button>
                {saveMsg && (
                  <span role="status" className={`flex items-center gap-1 text-sm ${saveMsg.ok ? 'text-success' : 'text-destructive'}`}>
                    {saveMsg.ok && <Check className="h-4 w-4" />}{saveMsg.text}
                  </span>
                )}
              </div>
            )}
            <PerformanceReportView key={`${result.data.generated_at}`} data={result.data} allRows={result.allRows} />
          </>
        )}
      </div>
    </div>
  );
}
