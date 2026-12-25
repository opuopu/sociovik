'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { listAllWorkspaceAccounts } from '@/lib/team-access';
import { listAccountGroups } from '@/lib/account-groups';
import { fetchFolders, type LibraryFolder } from '@/lib/library';
import { parsePlanLimits } from '@/lib/pricing';
import { approvalNotice } from '@/lib/compose-plan';
import { type ImportAccount, type ImportGroup, type ImportOutcome } from '@/lib/post-import';
import {
  MAX_FILE_BYTES, addLibraryResults, addScheduleResults, bulkFileProblem, chunkRpcRows, countProblems, emptyOutcome, networkLimits, parseBulkCsv,
  rowLimit, sampleCsv, summarizeBulk, toRpcRows, validateBulkRows,
  type BulkMode, type BulkRow, type BulkRpcResult, type LibraryOutcome,
} from '@/lib/bulk-import';
import { useNeedsApproval } from '@/components/publish/use-approval';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Spinner } from '@/components/ux/spinner';
import { Download, Upload, AlertCircle, CheckCircle, Calendar, FolderOpen, Trash2, ArrowLeft, ArrowRight, Info } from 'lucide-react';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';
const PAGE_ROWS = 50;
const STEPS = ['Upload CSV', 'Review content', 'Select accounts'] as const;

export function ImportFlow() {
  const { user, profile } = useAuth();
  const { workspace, role } = useWorkspace();
  const approval = useNeedsApproval();

  const [accounts, setAccounts] = useState<ImportAccount[]>([]);
  const [groups, setGroups] = useState<ImportGroup[]>([]);
  const [folders, setFolders] = useState<LibraryFolder[]>([]);
  const [postTags, setPostTags] = useState<string[]>([]);
  const [clients, setClients] = useState<{ id: string; name: string; accountIds: string[] }[]>([]);
  const [clientId, setClientId] = useState('');
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [foldersLoading, setFoldersLoading] = useState(false);
  const [planBatch, setPlanBatch] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [mode, setMode] = useState<BulkMode>('schedule');
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<BulkRow[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [visible, setVisible] = useState(PAGE_ROWS);
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [folderId, setFolderId] = useState<string>('');
  const [checkedAt, setCheckedAt] = useState(() => Date.now());

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [libOutcome, setLibOutcome] = useState<LibraryOutcome | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const runningRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const timeZone = workspace?.timezone || 'UTC';
  const maxRows = rowLimit(planBatch);
  const canEditLibrary = !!role && role !== 'client';
  const canCreatePostTags = role === 'master_admin' || role === 'admin' || role === 'manager';

  useEffect(() => {
    if (!workspace) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    (async () => {
      const res = await listAllWorkspaceAccounts(workspace.id);
      if (cancelled) return;
      if (res.error) { setLoadError(res.error); setLoading(false); return; }
      setAccounts(res.accounts
        .filter((a) => a.can_post && a.is_active !== false && a.platform !== 'whatsapp')
        .map((a) => ({ id: a.id, platform: a.platform, name: a.name ?? '', handle: a.username, connection_status: a.connection_status })));
      // The rest helps only. If it cannot be read the import still works with what is known.
      const staff = !!role && role !== 'client';
      // Clients and the accounts assigned to them (list_client_accounts). Staff only; read in pages of 1000.
      const readClients = async () => {
        const rows: { client_id: string; client_name: string; account_id: string }[] = [];
        for (let from = 0; from < 5000; from += 1000) {
          const { data, error } = await supabase.rpc('list_client_accounts', { p_workspace_id: workspace.id }).range(from, from + 999);
          if (error) return null;
          rows.push(...((data ?? []) as typeof rows));
          if ((data ?? []).length < 1000) break;
        }
        return rows;
      };
      const [g, t, f, pl, cl] = await Promise.all([
        staff ? listAccountGroups(workspace.id).catch(() => null) : Promise.resolve(null),
        supabase.from('post_tags').select('name').eq('workspace_id', workspace.id).limit(1000),
        fetchFolders(workspace.id).catch(() => null),
        supabase.from('plan_limits').select('*'),
        staff ? readClients().catch(() => null) : Promise.resolve(null),
      ]);
      if (cancelled) return;
      setGroupsError(g?.error ?? (staff && !g ? 'Could not load groups.' : null));
      if (g && !g.error) setGroups(g.groups.map((x) => ({ id: x.id, name: x.name, accountIds: x.accounts.map((a) => a.id) })));
      setPostTags(((t.data ?? []) as { name: string }[]).map((x) => x.name));
      // Only accounts the person can post to count; a client with none of them is not listed.
      const usable = new Set(res.accounts.filter((a) => a.can_post && a.is_active !== false && a.platform !== 'whatsapp').map((a) => a.id));
      const byClient = new Map<string, { id: string; name: string; accountIds: string[] }>();
      for (const r of cl ?? []) {
        if (!usable.has(r.account_id)) continue;
        const c = byClient.get(r.client_id) ?? { id: r.client_id, name: r.client_name || 'Client', accountIds: [] };
        if (!c.accountIds.includes(r.account_id)) c.accountIds.push(r.account_id);
        byClient.set(r.client_id, c);
      }
      setClients(Array.from(byClient.values()));
      setClientId('');
      if (f && !f.error) setFolders(f.folders);
      const key = workspace.plan || profile?.plan;
      const limit = parsePlanLimits(pl.data).find((p) => p.plan_key === key);
      setPlanBatch(limit ? limit.bulk_schedule_batch : null);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [workspace, role, profile?.plan, reloadKey]);

  // Posts and library share one tag list (post_tags).
  const existingTags = postTags;
  const canCreateTags = mode === 'schedule' ? canCreatePostTags : canEditLibrary;
  const resolved = useMemo(() => validateBulkRows(rows, {
    mode, timeZone, now: checkedAt, accounts, groups, defaultAccountIds: selected, requireAccounts: step === 3, existingTags, canCreateTags,
  }), [rows, mode, timeZone, checkedAt, accounts, groups, selected, step, existingTags, canCreateTags]);
  const summary = useMemo(() => summarizeBulk(resolved), [resolved]);
  const tooBig = useMemo(() => bulkFileProblem(resolved, mode, maxRows), [resolved, mode, maxRows]);
  // One list, one count: step 2 and step 3 both read `resolved`. A row that only lacks an account is not a problem row.
  const { problems: problemCount, noAccount: noAccountCount } = useMemo(() => countProblems(resolved), [resolved]);
  // The filter turns itself off when no problem row is left, so the table is never empty by a hidden filter.
  const filterOn = onlyProblems && problemCount > 0;
  const shown = (filterOn ? resolved.filter((r) => r.errors.length > 0) : resolved).slice(0, visible);
  const hiddenCount = (filterOn ? summary.invalid : resolved.length) - shown.length;
  useEffect(() => { if (onlyProblems && problemCount === 0) setOnlyProblems(false); }, [onlyProblems, problemCount]);

  const refreshFolders = async () => {
    if (!workspace) return;
    setFoldersLoading(true);
    const f = await fetchFolders(workspace.id).catch(() => null);
    if (f && !f.error) setFolders(f.folders);
    setFoldersLoading(false);
  };
  // A folder made in the library (another tab) shows up when the person comes back here.
  useEffect(() => {
    if (mode !== 'library' || step !== 3) return;
    refreshFolders();
    const onFocus = () => { refreshFolders(); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, step, workspace?.id]);

  const reset = () => {
    setRows([]); setFileName(''); setFileError(null); setStep(1); setOutcome(null); setLibOutcome(null); setSaveError(null);
    setSelected([]); setVisible(PAGE_ROWS); setOnlyProblems(false);
  };

  const downloadSample = () => {
    const url = URL.createObjectURL(new Blob(['\ufeff' + sampleCsv()], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bulk-import-sample.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const onFile = async (file: File | undefined | null) => {
    if (!file) return;
    reset();
    setCheckedAt(Date.now());
    setFileName(file.name);
    if (file.size > MAX_FILE_BYTES) { setFileError('The file is larger than 2 MB. Split it into smaller files.'); return; }
    const parsed = parseBulkCsv(await file.text(), maxRows);
    setRows(parsed.rows);
    setFileError(parsed.error);
    if (!parsed.error) setStep(2);
  };

  const edit = (line: number, key: keyof BulkRow, value: string) => {
    setOutcome(null); setLibOutcome(null);
    setRows((rs) => rs.map((r) => (r.line === line ? { ...r, [key]: value } : r)));
  };
  const remove = (line: number) => setRows((rs) => rs.filter((r) => r.line !== line));

  const q = search.trim().toLowerCase();
  const clientAccounts = useMemo(() => clients.find((c) => c.id === clientId)?.accountIds ?? null, [clients, clientId]);
  const matches = useMemo(() => accounts.filter((a) => (!clientAccounts || clientAccounts.includes(a.id))
    && (!q || `${a.name} ${a.handle ?? ''} ${a.platform}`.toLowerCase().includes(q))), [accounts, q, clientAccounts]);
  const allShown = matches.length > 0 && matches.every((a) => selected.includes(a.id));
  const toggleShown = () => {
    const ids = matches.map((a) => a.id);
    setSelected((s) => (allShown ? s.filter((x) => !ids.includes(x)) : Array.from(new Set([...s, ...ids]))));
  };
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const toggleGroup = (g: ImportGroup) => {
    const ids = g.accountIds.filter((id) => accounts.some((a) => a.id === id));
    setSelected((s) => (ids.every((id) => s.includes(id)) ? s.filter((x) => !ids.includes(x)) : Array.from(new Set([...s, ...ids]))));
  };

  const canStart = !running && approval.ready && summary.valid > 0 && !tooBig && (mode === 'library' ? canEditLibrary : true);

  // The server checks every row again and saves posts and tag links together (bulk_import_posts).
  // A row that was saved by an earlier try is not saved twice, so "Try again" is safe.
  const start = async (): Promise<void> => {
    if (runningRef.current || !user || !workspace || !approval.ready || tooBig) return;
    // Every row is checked again with the time of now, then sent.
    const now = Date.now();
    setCheckedAt(now);
    const fresh = validateBulkRows(rows, { mode, timeZone, now, accounts, groups, defaultAccountIds: selected, requireAccounts: mode === 'schedule', existingTags, canCreateTags });
    if (bulkFileProblem(fresh, mode, maxRows)) return;
    const items = toRpcRows(fresh, mode, folderId || null);
    if (items.length === 0) return;
    runningRef.current = true;
    setRunning(true); setOutcome(null); setLibOutcome(null); setSaveError(null);
    try {
      const total = items.reduce((n, it) => n + it.posts, 0);
      let done = 0;
      setProgress({ done, total });
      const posts = emptyOutcome();
      const lib: LibraryOutcome = { captions: 0, media: 0, existing: 0, failed: [] };
      for (const part of chunkRpcRows(items)) {
        let results: BulkRpcResult[] | null = null;
        let error: string | null = null;
        try {
          const res = await supabase.rpc('bulk_import_posts', { p_workspace_id: workspace.id, p_rows: part.map((it) => it.row), p_mode: mode });
          if (res.error) error = res.error.message;
          else results = (res.data ?? []) as BulkRpcResult[];
        } catch (e: any) {
          error = e?.message ?? 'Request failed';
        }
        if (mode === 'library') addLibraryResults(lib, part, results, error);
        else addScheduleResults(posts, part, results, error);
        done += part.reduce((n, it) => n + it.posts, 0);
        setProgress({ done, total });
      }
      if (mode === 'library') setLibOutcome(lib); else setOutcome(posts);
      // New tags were made by the server: read the list again, so the rows show them as known.
      const { data: tagRows } = await supabase.from('post_tags').select('name').eq('workspace_id', workspace.id).limit(1000);
      if (tagRows) setPostTags((tagRows as { name: string }[]).map((x) => x.name));
      setCheckedAt(Date.now());
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  };

  if (loading) return <div className="flex justify-center py-16"><Spinner label="Loading your accounts" className="h-6 w-6" /></div>;
  if (loadError) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-destructive-soft p-4 text-sm text-destructive">
        <span className="min-w-0 break-words">Could not load your accounts. {loadError}</span>
        <Button variant="outline" onClick={() => setReloadKey((k) => k + 1)}>Retry</Button>
      </div>
    );
  }

  const notice = approvalNotice('schedule', approval.needs);
  const failedCount = outcome?.failed.reduce((n, f) => n + f.keys.length, 0) ?? 0;
  const blockedCount = outcome?.blocked.reduce((n, b) => n + b.count, 0) ?? 0;
  const finished = !!((outcome && failedCount === 0 && !outcome.submitError) || (libOutcome && libOutcome.failed.length === 0));
  const limits = networkLimits(Array.from(new Set(accounts.map((a) => a.platform))));
  const summaryText = summary.valid === 0
    ? (mode === 'schedule' && selected.length === 0 ? 'Select at least one account.' : 'No row is ready.')
    : mode === 'schedule' ? `${summary.valid} rows (${summary.posts} posts) will be scheduled.` : `${summary.valid} rows will be saved.`;

  return (
    <div className="space-y-6">
      <div role="group" aria-label="What to do with the file" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {([
          ['schedule', 'Schedule in bulk', 'Each row becomes a scheduled post on the accounts you choose.', Calendar],
          ['library', 'Import to library', 'Save captions and media links in a library folder. Nothing is posted.', FolderOpen],
        ] as const).map(([id, label, hint, Icon]) => (
          <button key={id} type="button" aria-pressed={mode === id} disabled={running || (id === 'library' && !canEditLibrary)}
            onClick={() => { setMode(id); setOutcome(null); setLibOutcome(null); }}
            className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-colors disabled:opacity-50 ${FOCUS} ${mode === id ? 'border-primary bg-primary/10' : 'border-input hover:bg-muted'}`}>
            <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${mode === id ? 'text-primary' : 'text-muted-foreground'}`} aria-hidden="true" />
            <span className="min-w-0"><span className="block text-sm font-semibold text-foreground">{label}</span><span className="block text-sm text-muted-foreground">{hint}</span></span>
          </button>
        ))}
      </div>

      <ol className="flex flex-wrap gap-2" aria-label="Steps">
        {STEPS.map((s, i) => {
          const n = (i + 1) as 1 | 2 | 3;
          const label = n === 3 && mode === 'library' ? 'Choose folder' : s;
          return (
            <li key={s} aria-current={step === n ? 'step' : undefined}
              className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm ${step === n ? 'border-primary bg-primary/10 font-semibold text-foreground' : n < step ? 'border-border text-foreground' : 'border-border text-muted-foreground'}`}>
              <span className={`flex h-5 w-5 items-center justify-center rounded-full text-xs tabular-nums ${n < step ? 'bg-success text-white' : step === n ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>{n < step ? <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" /> : n}</span>
              {label}
            </li>
          );
        })}
      </ol>

      {step === 1 && (
        <Card className="space-y-4 p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-foreground">Upload your CSV file</h2>
          <div
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); onFile(e.dataTransfer.files?.[0]); }}
            className={`flex flex-col items-center gap-3 rounded-xl border-2 border-dashed p-8 text-center transition-colors ${dragging ? 'border-primary bg-primary/10' : 'border-input'}`}>
            <Upload className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
            <p className="text-sm text-foreground">Drag and drop a CSV file here, or</p>
            <input ref={fileRef} type="file" accept=".csv,.txt,text/csv" className="hidden" aria-label="Choose a CSV file"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; onFile(f); }} />
            <Button onClick={() => fileRef.current?.click()}>Browse files</Button>
            <p className="text-xs text-muted-foreground">CSV, up to 2 MB and {maxRows} rows.</p>
          </div>
          {fileName && <p className="break-all text-sm text-muted-foreground">File: {fileName}</p>}
          {fileError && <p role="alert" className="flex items-start gap-2 rounded-lg bg-destructive-soft p-3 text-sm text-destructive"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{fileError}</p>}
          <Button variant="outline" onClick={downloadSample}><Download className="mr-2 h-4 w-4" aria-hidden="true" />Download sample CSV</Button>
          <div className="rounded-lg bg-muted p-4 text-sm">
            <p className="mb-2 flex items-center gap-2 font-semibold text-foreground"><Info className="h-4 w-4" aria-hidden="true" />File format</p>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li><strong className="text-foreground">text</strong> (required): the caption.</li>
              <li><strong className="text-foreground">media urls</strong>: one video or several images, separated by a semicolon ( ; ). Public http or https links only.</li>
              {mode === 'schedule' && (
                <>
                  <li><strong className="text-foreground">date time</strong>: like 2026-12-31 18:30 or 31/12/2026 6:30 PM (day first), in <strong className="text-foreground">{timeZone}</strong>, the time zone of this workspace.</li>
                  <li><strong className="text-foreground">first comment</strong>: posted right after the post, on Facebook, Instagram, YouTube and LinkedIn.</li>
                  <li><strong className="text-foreground">account ids</strong>: optional. Leave empty to use the accounts you choose in step 3.</li>
                </>
              )}
              <li><strong className="text-foreground">tags</strong>: separated by a semicolon.{mode === 'schedule' && !canCreatePostTags ? ' Your role can use existing tags only.' : ' New tags are created for you.'}</li>
            </ul>
          </div>
        </Card>
      )}

      {step === 2 && rows.length > 0 && (
        <Card className="space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-foreground">Review content</h2>
            <div className="flex flex-wrap gap-2" aria-live="polite">
              <Badge variant="success">{summary.valid} ready</Badge>
              {problemCount > 0 && <Badge variant="destructive">{problemCount} with problems</Badge>}
            </div>
          </div>
          <p className="text-sm text-muted-foreground">Change any cell to fix a problem. Rows with problems are left out.{mode === 'schedule' && <> Times are in {timeZone}.</>}</p>
          {mode === 'schedule' && limits.length > 0 && (
            <details className="rounded-lg bg-muted p-3 text-sm">
              <summary className={`cursor-pointer font-medium text-foreground ${FOCUS}`}>Text limits of your networks</summary>
              <ul className="mt-2 grid gap-1 text-muted-foreground sm:grid-cols-2">
                {limits.map((l) => <li key={l.platform} className="flex justify-between gap-2"><span>{l.label}</span><span className="tabular-nums">{l.maxChars.toLocaleString('en-IN')} characters</span></li>)}
              </ul>
            </details>
          )}
          {tooBig && <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{tooBig}</p>}
          {problemCount > 0 && (
            <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-foreground">
              <input type="checkbox" checked={onlyProblems} onChange={(e) => { setOnlyProblems(e.target.checked); setVisible(PAGE_ROWS); }} className="h-4 w-4" />
              Show only rows with problems
            </label>
          )}
          <div className="relative overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[56rem] text-left text-sm">
              <caption className="sr-only">Rows of the file. Each cell can be edited.</caption>
              <thead className="bg-muted text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">Row</th>
                  <th scope="col" className="px-3 py-2 font-medium">Text</th>
                  <th scope="col" className="px-3 py-2 font-medium">Media URLs</th>
                  {mode === 'schedule' && <th scope="col" className="px-3 py-2 font-medium">Date time</th>}
                  {mode === 'schedule' && <th scope="col" className="px-3 py-2 font-medium">First comment</th>}
                  <th scope="col" className="px-3 py-2 font-medium">Tags</th>
                  <th scope="col" className="px-3 py-2 font-medium">Result</th>
                  <th scope="col" className="px-3 py-2"><span className="sr-only">Remove</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shown.map((r) => {
                  const cell = (key: keyof BulkRow, label: string, w: string) => (
                    <td className="px-2 py-2 align-top">
                      <Input aria-label={`${label}, row ${r.line}`} value={r[key] as string} onChange={(e) => edit(r.line, key, e.target.value)} className={`h-9 ${w}`} disabled={running} />
                    </td>
                  );
                  return (
                    <tr key={r.line} className="align-top">
                      <td className="px-3 py-3 tabular-nums text-muted-foreground">{r.line}</td>
                      {cell('text', 'Text', 'min-w-[14rem]')}
                      {cell('media', 'Media URLs', 'min-w-[12rem]')}
                      {mode === 'schedule' && cell('when', 'Date time', 'min-w-[10rem]')}
                      {mode === 'schedule' && cell('comment', 'First comment', 'min-w-[10rem]')}
                      {cell('tags', 'Tags', 'min-w-[8rem]')}
                      <td className="min-w-[14rem] px-3 py-3">
                        {r.errors.length === 0 ? (
                          <span className="inline-flex items-center gap-1.5 text-success"><CheckCircle className="h-4 w-4" aria-hidden="true" />Ready</span>
                        ) : (
                          <ul className="space-y-1 text-destructive">
                            {r.errors.map((e, i) => <li key={i} className="flex items-start gap-1.5 break-words"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0">{e}</span></li>)}
                          </ul>
                        )}
                        {r.notes.map((n, i) => <p key={i} className="mt-1 text-xs text-warning">{n}</p>)}
                        {r.newTags.length > 0 && r.errors.length === 0 && <p className="mt-1 text-xs text-muted-foreground">New tag: {r.newTags.join(', ')}</p>}
                      </td>
                      <td className="px-2 py-2 align-top">
                        <Button variant="ghost" size="icon" aria-label={`Remove row ${r.line}`} onClick={() => remove(r.line)} disabled={running}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {hiddenCount > 0 && <Button variant="outline" onClick={() => setVisible((v) => v + PAGE_ROWS)}>Show {Math.min(PAGE_ROWS, hiddenCount)} more rows ({hiddenCount} not shown)</Button>}
          <div className="flex flex-wrap justify-between gap-2">
            <Button variant="outline" onClick={reset}><ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />Upload another file</Button>
            <Button onClick={() => { setCheckedAt(Date.now()); setStep(3); }} disabled={rows.length === 0 || !!tooBig}>
              {mode === 'schedule' ? 'Select accounts' : 'Choose folder'}<ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </Card>
      )}

      {step === 3 && (
        <>
          <Card className="space-y-4 p-5 sm:p-6">
            {mode === 'schedule' ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold text-foreground">Select accounts</h2>
                  <Badge variant="secondary">{selected.length} selected</Badge>
                </div>
                <p className="text-sm text-muted-foreground">These accounts get every row that has no account ids of its own.</p>
                {groups.length === 0 && role !== 'client' && (
                  <p className="text-sm text-muted-foreground">{groupsError ? `${groupsError} Groups are not available right now.` : 'No groups yet'}</p>
                )}
                {groups.length > 0 && (
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Groups">
                    {groups.map((g) => {
                      const ids = g.accountIds.filter((id) => accounts.some((a) => a.id === id));
                      const on = ids.length > 0 && ids.every((id) => selected.includes(id));
                      return (
                        <button key={g.id} type="button" aria-pressed={on} disabled={ids.length === 0} onClick={() => toggleGroup(g)}
                          className={`min-h-9 rounded-full border px-3 text-sm ${FOCUS} ${on ? 'border-primary bg-primary/10 font-semibold text-foreground' : 'border-input text-muted-foreground hover:bg-muted'}`}>
                          {g.name} ({ids.length})
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input type="search" placeholder="Search accounts" aria-label="Search accounts" value={search} onChange={(e) => setSearch(e.target.value)} className="sm:flex-1" />
                  {clients.length === 0 && role !== 'client' && <p className="flex h-10 items-center text-sm text-muted-foreground">No clients yet</p>}
                  {clients.length > 0 && (
                    <select aria-label="Clients" value={clientId} onChange={(e) => setClientId(e.target.value)}
                      className={`h-10 w-full rounded-lg border border-input bg-background px-3 text-sm sm:w-56 ${FOCUS}`}>
                      <option value="">All clients</option>
                      {clients.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.accountIds.length})</option>)}
                    </select>
                  )}
                </div>
                {matches.length > 0 && matches.length <= 200 && (
                  <Button variant="outline" size="sm" className="self-start" onClick={toggleShown} disabled={running}>
                    {allShown ? 'Clear these' : `Select all ${matches.length} shown`}
                  </Button>
                )}
                {accounts.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No accounts you can post to. <Link href="/dashboard/accounts" className="font-semibold text-primary underline">Connect social accounts</Link></p>
                ) : (
                  <ul className="max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                    {matches.slice(0, 200).map((a) => (
                      <li key={a.id}>
                        <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted">
                          <input type="checkbox" className="h-4 w-4" checked={selected.includes(a.id)} onChange={() => toggle(a.id)} />
                          <span className="min-w-0 flex-1 truncate text-sm text-foreground">{a.name || a.handle}</span>
                          <span className="text-xs text-muted-foreground">{a.platform}</span>
                          {a.connection_status && a.connection_status !== 'connected' && <Badge variant="destructive">Not connected</Badge>}
                        </label>
                      </li>
                    ))}
                    {matches.length === 0 && <li className="p-3 text-sm text-muted-foreground">{clientId && !q ? 'This client has no account you can post to.' : 'No account matches.'}</li>}
                  </ul>
                )}
                {matches.length > 200 && <p className="text-xs text-muted-foreground">{matches.length - 200} more match. Search to see them.</p>}
              </>
            ) : (
              <>
                <h2 className="text-lg font-semibold text-foreground">Choose a library folder</h2>
                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium text-foreground">Folder</span>
                  <select value={folderId} onChange={(e) => setFolderId(e.target.value)} disabled={running}
                    className={`h-10 w-full rounded-lg border border-input bg-background px-3 text-sm ${FOCUS}`}>
                    <option value="">No folder</option>
                    {folders.map((f) => <option key={f.id} value={f.id}>{f.parent_id ? `${folders.find((p) => p.id === f.parent_id)?.name ?? ''} / ` : ''}{f.name}</option>)}
                  </select>
                </label>
                <p className="text-sm text-muted-foreground">Each caption is saved as a library caption. Each media URL is saved as a media link. To make a folder, open the <Link href="/dashboard/library" className="font-semibold text-primary underline" target="_blank" rel="noopener">library</Link>, then come back: the list refreshes.</p>
                <Button variant="outline" size="sm" onClick={refreshFolders} disabled={running || foldersLoading}>{foldersLoading ? 'Refreshing…' : 'Refresh folders'}</Button>
              </>
            )}
            {problemCount > 0 && <p role="alert" className="rounded-lg bg-warning-soft p-3 text-sm text-warning">{problemCount} {problemCount === 1 ? 'row has a problem and will' : 'rows have problems and will'} be left out. Go back to fix {problemCount === 1 ? 'it' : 'them'}.</p>}
            {mode === 'schedule' && noAccountCount > 0 && <p role="status" className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">{noAccountCount} {noAccountCount === 1 ? 'row has' : 'rows have'} no account yet. Choose accounts above.</p>}
            {notice && mode === 'schedule' && <p role="status" className="rounded-lg bg-info-soft p-3 text-sm text-info">{notice}</p>}
          </Card>

          <div className="sticky bottom-3 z-10 space-y-3 rounded-xl border border-border bg-card p-4 shadow-float">
            {running && (
              <div>
                <p role="status" className="mb-1.5 text-sm font-medium tabular-nums text-foreground">Saving {progress.done} of {progress.total}…</p>
                <Progress value={progress.total ? (progress.done / progress.total) * 100 : 0} className="h-2" aria-hidden="true" />
              </div>
            )}
            {!running && outcome && (
              <div role="status" className="space-y-1 text-sm">
                <p className="font-semibold text-foreground">
                  {outcome.created} saved{outcome.promoted > 0 ? `, ${outcome.promoted} earlier drafts are now scheduled` : ''}{outcome.alreadyThere - outcome.promoted - blockedCount > 0 ? `, ${outcome.alreadyThere - outcome.promoted - blockedCount} were already saved by an earlier try` : ''}{failedCount > 0 ? `, ${failedCount} not saved` : ''}.
                </p>
                {outcome.blocked.map((b) => <p key={b.status} className="text-warning">{b.count} post{b.count === 1 ? '' : 's'} saved earlier now {b.count === 1 ? 'has' : 'have'} the status &quot;{b.status}&quot; and {b.count === 1 ? 'was' : 'were'} not changed.</p>)}
                {outcome.expired.keys.length > 0 && <p className="text-destructive">{outcome.expired.keys.length} posts (rows {outcome.expired.lines.join(', ')}) were not saved because their time passed. Fix the times in step 2.</p>}
                {outcome.failed.map((f, i) => <p key={i} className="break-words text-destructive">Rows {f.lines.join(', ')}: {f.error}</p>)}
                {outcome.submitError && <p className="break-words text-destructive">{outcome.unsentIds.length} posts are saved as drafts but were not sent for approval: {outcome.submitError} Try again to send them.</p>}
              </div>
            )}
            {!running && libOutcome && (
              <div role="status" className="space-y-1 text-sm">
                <p className="font-semibold text-foreground">{libOutcome.captions} captions and {libOutcome.media} media links saved to the library{libOutcome.existing ? `, ${libOutcome.existing} were already saved by an earlier try` : ''}.</p>
                {libOutcome.failed.map((f, i) => <p key={i} className="break-words text-destructive">Rows {f.lines.join(', ')}: {f.error}</p>)}
              </div>
            )}
            {saveError && <p role="alert" className="break-words text-sm text-destructive">{saveError}</p>}
            {finished && (
              <p className="text-sm text-muted-foreground">
                {mode === 'schedule'
                  ? <>Open <Link href="/dashboard/publish/scheduled" className="font-semibold text-primary underline">Scheduled</Link> to see the posts.</>
                  : <>Open the <Link href="/dashboard/library" className="font-semibold text-primary underline">library</Link> to see them.</>}
              </p>
            )}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <Button variant="outline" onClick={() => setStep(2)} disabled={running}><ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />Back</Button>
              <p className="min-w-0 text-sm text-muted-foreground">{summaryText}</p>
              <Button size="lg" className="w-full sm:w-auto sm:min-w-[13rem]" onClick={start} pending={running} disabled={!canStart}>
                {outcome && (failedCount > 0 || outcome.unsentIds.length > 0) ? 'Try again'
                  : mode === 'library' ? 'Import to library'
                  : approval.needs ? 'Schedule and send for approval' : 'Schedule posts'}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
