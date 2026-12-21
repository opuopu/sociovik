'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { listAllWorkspaceAccounts, submitPostsForApproval } from '@/lib/team-access';
import { listAccountGroups } from '@/lib/account-groups';
import { approvalNotice } from '@/lib/compose-plan';
import {
  MAX_ROWS, exampleCsv, fileProblem, parsePostCsv, planPosts, runImport, summarize, toInsertRow, validateRows,
  type ImportAccount, type ImportGroup, type ImportMode, type ImportOutcome, type ImportRow, type PlannedPost,
} from '@/lib/post-import';
import { useNeedsApproval } from '@/components/publish/use-approval';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Spinner } from '@/components/ux/spinner';
import { Download, Upload, AlertCircle, CheckCircle, Calendar, Save } from 'lucide-react';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';
const MAX_FILE_BYTES = 2 * 1024 * 1024;

export function ImportFlow() {
  const { user } = useAuth();
  const { workspace, role } = useWorkspace();
  const approval = useNeedsApproval();

  const [accounts, setAccounts] = useState<ImportAccount[]>([]);
  const [groups, setGroups] = useState<ImportGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [mode, setMode] = useState<ImportMode>('schedule');
  const [onlyProblems, setOnlyProblems] = useState(false);
  // The moment the rows were last checked. It moves forward when the file is read and again when saving starts.
  const [checkedAt, setCheckedAt] = useState(() => Date.now());

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const runningRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const timeZone = useMemo(() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'your device time zone'; } catch { return 'your device time zone'; }
  }, []);

  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    if (!workspace) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    (async () => {
      const res = await listAllWorkspaceAccounts(workspace.id);
      if (cancelled) return;
      if (res.error) { setLoadError(res.error); setLoading(false); return; }
      const usable: ImportAccount[] = res.accounts
        .filter((a) => a.can_post && a.is_active !== false && a.platform !== 'whatsapp')
        .map((a) => ({ id: a.id, platform: a.platform, name: a.name ?? '', handle: a.username, connection_status: a.connection_status }));
      setAccounts(usable);
      // Groups help only; if they cannot be read, names and @usernames still work.
      if (role && role !== 'client') {
        const g = await listAccountGroups(workspace.id).catch(() => null);
        if (!cancelled && g && !g.error) setGroups(g.groups.map((x) => ({ id: x.id, name: x.name, accountIds: x.accounts.map((a) => a.id) })));
      }
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [workspace, role, reloadKey]);

  const resolved = useMemo(() => validateRows(rows, accounts, groups, mode, checkedAt), [rows, accounts, groups, mode, checkedAt]);
  const summary = useMemo(() => summarize(resolved), [resolved]);
  const tooBig = useMemo(() => fileProblem(resolved), [resolved]);
  const shown = onlyProblems ? resolved.filter((r) => r.errors.length > 0) : resolved;
  const nameOf = useMemo(() => new Map(accounts.map((a) => [a.id, a.name || a.handle || a.platform])), [accounts]);

  const downloadExample = () => {
    const csv = exampleCsv(accounts[0]?.name || 'My account name');
    const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'import-posts-example.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setOutcome(null);
    setCheckedAt(Date.now());
    setFileName(file.name);
    if (file.size > MAX_FILE_BYTES) { setRows([]); setFileError('The file is larger than 2 MB. Split it into smaller files.'); return; }
    const parsed = parsePostCsv(await file.text());
    setRows(parsed.rows);
    setFileError(parsed.error);
  };

  const start = async (): Promise<void> => {
    if (runningRef.current || !user || !workspace || !approval.ready || tooBig) return;
    // Check every row again with the time of now: the file may have been open for a while.
    const now = Date.now();
    const fresh = validateRows(rows, accounts, groups, mode, now);
    setCheckedAt(now);
    const plan: PlannedPost[] = planPosts(fresh, accounts);
    if (plan.length === 0) { setOutcome(null); return; }
    runningRef.current = true;
    setRunning(true);
    setOutcome(null);
    setProgress({ done: 0, total: plan.length });
    const byKey = new Map(plan.map((p) => [p.key, p]));
    try {
      const result = await runImport(plan, { mode, needs: approval.needs }, {
        findExisting: async (keys) => {
          const { data, error } = await supabase.from('publishing_posts').select('id, status, approval_status, metadata')
            .eq('user_id', user.id).eq('workspace_id', workspace.id).in('metadata->>import_key', keys);
          if (error) throw new Error(error.message);
          return (data ?? []).map((r: any) => ({ key: r.metadata?.import_key as string, id: r.id as string, approval_status: r.approval_status as string | null, status: r.status as string | null }));
        },
        insertBatch: async (posts) => {
          const { data, error } = await supabase.from('publishing_posts')
            .insert(posts.map((p) => toInsertRow(byKey.get(p.key) as PlannedPost, mode, approval.needs, user.id, workspace.id)))
            .select('id, metadata');
          if (error) throw new Error(error.message);
          return (data ?? []).map((r: any) => ({ key: r.metadata?.import_key as string, id: r.id as string }));
        },
        promote: async (items) => {
          // Same fields as a post scheduled in the composer. Only drafts of this user change.
          for (const it of items) {
            const { data, error } = await supabase.from('publishing_posts')
              .update({ status: 'scheduled', scheduled_at: it.scheduledAt })
              .eq('id', it.id).eq('user_id', user.id).eq('status', 'draft').select('id');
            if (error) throw new Error(error.message);
            if (!data?.length) throw new Error('A draft changed while scheduling. Try again.');
          }
        },
        submit: (ids) => submitPostsForApproval(ids),
      }, setProgress);
      setOutcome(result);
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
  if (accounts.length === 0) {
    return (
      <Card className="p-5 text-sm text-muted-foreground">
        No accounts you can post to.{' '}
        <Link href="/dashboard/accounts" className="font-semibold text-primary underline">Connect social accounts</Link>
      </Card>
    );
  }

  const notice = approvalNotice(mode === 'schedule' ? 'schedule' : 'draft', approval.needs);
  const failedCount = outcome?.failed.reduce((n, f) => n + f.keys.length, 0) ?? 0;
  const blockedCount = outcome?.blocked.reduce((n, b) => n + b.count, 0) ?? 0;
  const canStart = !running && approval.ready && summary.valid > 0 && !tooBig;

  return (
    <div className="space-y-6">
      <Card className="space-y-4 p-5 sm:p-6">
        <h2 className="text-lg font-semibold text-foreground">1. Choose a file</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Columns: date, time, text, accounts, media link, link, hashtags. Up to {MAX_ROWS} rows.</li>
          <li>Date as 2026-12-31 or 31/12/2026. Time as 18:30 or 6:30 PM. Both are in your time zone: <strong className="font-semibold text-foreground">{timeZone}</strong>.</li>
          <li>Accounts: an account name, an @username or a group name. Separate several with a semicolon ( ; ).</li>
          <li>Instagram, TikTok, Pinterest and YouTube posts need a media link.</li>
        </ul>
        <div className="grid gap-2 sm:flex sm:flex-wrap">
          <Button variant="outline" onClick={downloadExample}><Download className="mr-2 h-4 w-4" aria-hidden="true" />Download example file</Button>
          <input ref={fileRef} type="file" accept=".csv,.txt,text/csv" className="hidden" aria-label="Choose a CSV file"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; onFile(f); }} />
          <Button onClick={() => fileRef.current?.click()} disabled={running}><Upload className="mr-2 h-4 w-4" aria-hidden="true" />Choose CSV file</Button>
        </div>
        {fileName && <p className="break-all text-sm text-muted-foreground">File: {fileName}</p>}
        {fileError && <p role="alert" className="flex items-start gap-2 rounded-lg bg-destructive-soft p-3 text-sm text-destructive"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{fileError}</p>}
      </Card>

      {rows.length > 0 && (
        <>
          <Card className="space-y-4 p-5 sm:p-6">
            <h2 className="text-lg font-semibold text-foreground">2. Schedule or save as drafts</h2>
            <div role="group" aria-label="What to do with the posts" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {([['schedule', 'Schedule posts', Calendar], ['draft', 'Save as drafts', Save]] as const).map(([id, label, Icon]) => (
                <button key={id} type="button" onClick={() => setMode(id)} aria-pressed={mode === id} disabled={running}
                  className={`flex min-h-12 items-center justify-center gap-2 rounded-lg border p-3 text-sm font-semibold transition-colors ${FOCUS} ${mode === id ? 'border-primary bg-primary/10 text-foreground' : 'border-input text-muted-foreground hover:bg-muted hover:text-foreground'}`}>
                  <Icon className={`h-4 w-4 ${mode === id ? 'text-primary' : ''}`} aria-hidden="true" />{label}
                </button>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              {mode === 'schedule' ? 'Each post goes out at its date and time. Times in the past are not accepted.' : 'Drafts are not sent. Open them on the Drafts page to edit or schedule them.'}
            </p>
            {notice && <p role="status" className="rounded-lg bg-info-soft p-3 text-sm text-info">{notice}</p>}
          </Card>

          <Card className="space-y-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-foreground">3. Check the rows</h2>
              <div className="flex flex-wrap gap-2" aria-live="polite">
                <Badge variant="success">{summary.valid} ready</Badge>
                {summary.invalid > 0 && <Badge variant="destructive">{summary.invalid} with problems</Badge>}
              </div>
            </div>
            {tooBig && <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{tooBig}</p>}
            {summary.invalid > 0 && (
              <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-foreground">
                <input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} className="h-4 w-4" />
                Show only rows with problems
              </label>
            )}
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[40rem] text-left text-sm">
                <caption className="sr-only">Rows of the file with their problems</caption>
                <thead className="bg-muted text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">Row</th>
                    <th scope="col" className="px-3 py-2 font-medium">When</th>
                    <th scope="col" className="px-3 py-2 font-medium">Text</th>
                    <th scope="col" className="px-3 py-2 font-medium">Accounts</th>
                    <th scope="col" className="px-3 py-2 font-medium">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {shown.map((r) => (
                    <tr key={r.line} className="align-top">
                      <td className="px-3 py-2 tabular-nums text-muted-foreground">{r.line}</td>
                      <td className="whitespace-nowrap px-3 py-2">{r.scheduledAt ? new Date(r.scheduledAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : `${r.date} ${r.time}`.trim() || '-'}</td>
                      <td className="max-w-[16rem] px-3 py-2"><p className="line-clamp-2 whitespace-pre-wrap break-words">{r.text || '-'}</p></td>
                      <td className="max-w-[14rem] px-3 py-2 break-words">
                        {r.accountIds.length > 0 ? r.accountIds.slice(0, 3).map((id) => nameOf.get(id)).join(', ') + (r.accountIds.length > 3 ? ` and ${r.accountIds.length - 3} more` : '') : <span className="text-muted-foreground">{r.accounts || '-'}</span>}
                      </td>
                      <td className="min-w-[14rem] px-3 py-2">
                        {r.errors.length === 0 ? (
                          <span className="inline-flex items-center gap-1.5 text-success"><CheckCircle className="h-4 w-4" aria-hidden="true" />Ready</span>
                        ) : (
                          <ul className="space-y-1 text-destructive">
                            {r.errors.map((e, i) => <li key={i} className="flex items-start gap-1.5 break-words"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0">{e}</span></li>)}
                          </ul>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="sticky bottom-3 z-10 space-y-3 rounded-xl border border-border bg-card p-4 shadow-float">
            {running && (
              <div>
                <p role="status" className="mb-1.5 text-sm font-medium tabular-nums text-foreground">Saving {progress.done} of {progress.total} posts…</p>
                <Progress value={progress.total ? (progress.done / progress.total) * 100 : 0} className="h-2" aria-hidden="true" />
              </div>
            )}
            {!running && outcome && (
              <div role="status" className="space-y-1 text-sm">
                <p className="font-semibold text-foreground">
                  {outcome.created} saved{outcome.promoted > 0 ? `, ${outcome.promoted} drafts from an earlier import are now scheduled` : ''}{outcome.alreadyThere - outcome.promoted - blockedCount > 0 ? `, ${outcome.alreadyThere - outcome.promoted - blockedCount} were already saved by an earlier try` : ''}{failedCount > 0 ? `, ${failedCount} not saved` : ''}.
                </p>
                {outcome.blocked.map((b) => (
                  <p key={b.status} className="break-words text-warning">{b.count} post{b.count === 1 ? ' was' : 's were'} saved by an earlier import and {b.status === 'published' ? 'already published' : b.status === 'cancelled' ? 'cancelled' : `now has the status "${b.status}"`}. {b.count === 1 ? 'It was' : 'They were'} not changed.</p>
                ))}
                {outcome.expired.keys.length > 0 && (
                  <p className="break-words text-destructive">{outcome.expired.keys.length} post{outcome.expired.keys.length === 1 ? '' : 's'} (rows {outcome.expired.lines.join(', ')}) were not saved because their time passed while importing. The table above shows them now.</p>
                )}
                {outcome.failed.map((f, i) => (
                  <p key={i} className="break-words text-destructive">Rows {f.lines.join(', ')}: {f.error}</p>
                ))}
                {outcome.submitError && <p className="break-words text-destructive">{outcome.unsentIds.length} posts are saved as drafts but were not sent for approval: {outcome.submitError} Try again to send them.</p>}
                {failedCount === 0 && !outcome.submitError && outcome.created + outcome.promoted > 0 && (
                  <p className="text-muted-foreground">
                    {mode === 'draft' ? <>Open <Link href="/dashboard/drafts" className="font-semibold text-primary underline">Drafts</Link> to see them.</>
                      : <>Open <Link href="/dashboard/publish/scheduled" className="font-semibold text-primary underline">Scheduled</Link> to see them.</>}
                  </p>
                )}
              </div>
            )}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="min-w-0 text-sm text-muted-foreground">
                {summary.valid === 0 ? 'No row is ready yet. Fix the file and choose it again.'
                  : summary.invalid > 0 ? `Rows with problems are left out. ${summary.valid} rows (${summary.posts} posts) will be saved.`
                  : `${summary.valid} rows (${summary.posts} posts) will be saved.`}
              </p>
              <Button size="lg" className="w-full shrink-0 sm:w-auto sm:min-w-[13rem]" onClick={start} pending={running} disabled={!canStart}>
                {outcome && (failedCount > 0 || outcome.unsentIds.length > 0) ? 'Try again'
                  : approval.needs && mode === 'schedule' ? 'Import and send for approval'
                  : mode === 'schedule' ? 'Import and schedule' : 'Import as drafts'}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
