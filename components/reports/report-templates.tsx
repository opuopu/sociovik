'use client';

import { useState } from 'react';
import { Bell, Copy, Pencil, Play, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { RELATIVE_PERIODS, type RelativePeriod, type ReportSettings } from '@/lib/performance-report';
import { BUILT_IN_TEMPLATES, TEMPLATE_NAME_MAX, copyName, parseSettings } from '@/lib/report-templates';
import { platformLabel } from '@/components/analytics/analytics-shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export interface ReportTemplate {
  id: string;
  name: string;
  created_by: string;
  settings: ReportSettings;
}

// The database allows 200 templates in a workspace, so one request reads them all.
export async function listTemplates(workspaceId: string): Promise<{ templates: ReportTemplate[]; error: string | null }> {
  const { data, error } = await supabase.from('report_templates')
    .select('id, name, created_by, settings').eq('workspace_id', workspaceId).order('name').order('id');
  if (error) return { templates: [], error: error.message };
  const templates: ReportTemplate[] = [];
  for (const row of data ?? []) {
    const settings = parseSettings(row.settings);
    if (settings) templates.push({ ...row, settings });
  }
  return { templates, error: null };
}

async function createTemplate(workspaceId: string, userId: string, name: string, settings: ReportSettings): Promise<string | null> {
  const { error } = await supabase.from('report_templates').insert({ workspace_id: workspaceId, created_by: userId, name, settings });
  return error?.message ?? null;
}

function NameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label htmlFor="template-name" className="mb-1.5 block text-sm font-medium text-foreground">Template name</label>
      <Input id="template-name" value={value} maxLength={TEMPLATE_NAME_MAX} autoFocus onChange={(e) => onChange(e.target.value)} className="h-10" />
    </div>
  );
}

function DialogForm({ title, busy, error, disabled, onSubmit, onClose, children }: {
  title: string; busy: boolean; error: string | null; disabled: boolean; onSubmit: () => void; onClose: () => void; children: React.ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!busy && !disabled) onSubmit(); }}>
          {children}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-11 flex-1" onClick={onClose}>Cancel</Button>
            <Button type="submit" className="h-11 flex-1" pending={busy} disabled={disabled}>Save</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SaveTemplateDialog({ workspaceId, userId, settings, suggestedName, onClose, onSaved }: {
  workspaceId: string; userId: string; settings: ReportSettings; suggestedName: string; onClose: () => void; onSaved: () => void;
}) {
  const [name, setName] = useState(suggestedName);
  const [period, setPeriod] = useState<RelativePeriod>(settings.period);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    const err = await createTemplate(workspaceId, userId, name.trim(), { ...settings, period });
    setBusy(false);
    if (err) setError(`Could not save the template: ${err}`); else onSaved();
  };
  return (
    <DialogForm title="Save as template" busy={busy} error={error} disabled={!name.trim()} onSubmit={submit} onClose={onClose}>
      <NameField value={name} onChange={setName} />
      <div>
        <label className="mb-1.5 block text-sm font-medium text-foreground">Period when it is used</label>
        <Select value={period} onValueChange={(v) => setPeriod(v as RelativePeriod)}>
          <SelectTrigger className="h-10" aria-label="Period when it is used"><SelectValue /></SelectTrigger>
          <SelectContent>{RELATIVE_PERIODS.map((p) => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}</SelectContent>
        </Select>
        <p className="mt-1 text-xs text-muted-foreground">Members with access to analytics can use this template. Each person sees only their own accounts in it.</p>
      </div>
    </DialogForm>
  );
}

function RenameDialog({ template, onClose, onSaved }: { template: ReportTemplate; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(template.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.from('report_templates').update({ name: name.trim() }).eq('id', template.id).select('id');
    setBusy(false);
    if (err || !data?.length) setError(`Could not rename the template: ${err?.message ?? 'only its maker or an admin can.'}`); else onSaved();
  };
  return (
    <DialogForm title="Rename template" busy={busy} error={error} disabled={!name.trim()} onSubmit={submit} onClose={onClose}>
      <NameField value={name} onChange={setName} />
    </DialogForm>
  );
}

function summary(s: ReportSettings): string {
  const a = s.accounts;
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const accounts = a.mode === 'platform' ? a.platforms.map(platformLabel).join(', ')
    : a.mode === 'groups' ? count(a.groupIds.length, 'group')
    : a.mode === 'accounts' ? count(a.accountIds.length, 'account') : 'All accounts';
  return [s.format === 'custom' ? 'Charts and PDF' : 'Table and CSV', RELATIVE_PERIODS.find((p) => p.id === s.period)?.label, accounts].filter(Boolean).join(' · ');
}

const iconBtn = 'flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40';

function Row({ name, text, kind, children }: { name: string; text: string; kind: ReportSettings['kind']; children: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-border bg-card p-4 shadow-card sm:flex-nowrap">
      <div className="min-w-0 flex-1 basis-full sm:basis-40">
        <p className="truncate text-sm font-semibold text-foreground">{name}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Badge className="border-0 bg-secondary text-muted-foreground">{kind === 'post' ? 'Post performance' : 'Profile performance'}</Badge>
          <span className="text-sm text-muted-foreground">{text}</span>
        </div>
      </div>
      <div className="ml-auto flex flex-shrink-0 items-center gap-1">{children}</div>
    </li>
  );
}

export interface ReportTemplateListProps {
  workspaceId: string;
  userId: string;
  isAdmin: boolean;
  templates: ReportTemplate[];
  onUse: (key: string, settings: ReportSettings) => void;
  // Missing when this person cannot send mail, or mail is not connected.
  onSchedule?: (template: ReportTemplate) => void;
  onChanged: () => void;
}

export function ReportTemplateList({ workspaceId, userId, isAdmin, templates, onUse, onSchedule, onChanged }: ReportTemplateListProps) {
  const [renaming, setRenaming] = useState<ReportTemplate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clone = async (name: string, settings: ReportSettings) => {
    setBusy(true);
    setError(null);
    const err = await createTemplate(workspaceId, userId, copyName(name, templates.map((t) => t.name)), settings);
    setBusy(false);
    if (err) setError(`Could not copy the template: ${err}`); else onChanged();
  };
  const remove = async (t: ReportTemplate) => {
    if (!window.confirm(`Delete the template "${t.name}"? Schedules made from it keep running.`)) return;
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.from('report_templates').delete().eq('id', t.id).select('id');
    setBusy(false);
    if (err || !data?.length) setError(`Could not delete the template: ${err?.message ?? 'only its maker or an admin can.'}`); else onChanged();
  };

  const use = (key: string, settings: ReportSettings) => (
    <Button variant="outline" size="sm" className="h-10" onClick={() => onUse(key, settings)}><Play className="mr-1.5 h-4 w-4" /> Use</Button>
  );
  const copy = (name: string, settings: ReportSettings) => (
    <button type="button" className={iconBtn} disabled={busy} onClick={() => clone(name, settings)} title="Make a copy" aria-label={`Make a copy of ${name}`}>
      <Copy className="h-4 w-4" />
    </button>
  );

  return (
    <div className="space-y-8">
      {error && <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{error}</p>}
      <section aria-label="Your templates">
        <h2 className="mb-3 text-base font-semibold text-foreground">Templates of this workspace</h2>
        {templates.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">
            No templates yet. Choose Save as template in the performance report, or copy a starting point below.
          </p>
        ) : (
          <ul className="space-y-3">
            {templates.map((t) => (
              <Row key={t.id} name={t.name} text={summary(t.settings)} kind={t.settings.kind}>
                {use(`template:${t.id}`, t.settings)}
                {onSchedule && (
                  <button type="button" className={iconBtn} onClick={() => onSchedule(t)} title="Schedule by email" aria-label={`Schedule ${t.name} by email`}>
                    <Bell className="h-4 w-4" />
                  </button>
                )}
                {copy(t.name, t.settings)}
                {(isAdmin || t.created_by === userId) && (
                  <>
                    <button type="button" className={iconBtn} onClick={() => setRenaming(t)} title="Rename" aria-label={`Rename ${t.name}`}><Pencil className="h-4 w-4" /></button>
                    <button type="button" className={`${iconBtn} hover:bg-destructive-soft hover:text-destructive`} disabled={busy} onClick={() => remove(t)} title="Delete" aria-label={`Delete ${t.name}`}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                )}
              </Row>
            ))}
          </ul>
        )}
      </section>
      <section aria-label="Starting points">
        <h2 className="mb-3 text-base font-semibold text-foreground">Starting points</h2>
        <ul className="space-y-3">
          {BUILT_IN_TEMPLATES.map((t) => (
            <Row key={t.id} name={t.name} text={t.description} kind={t.settings.kind}>
              {use(`builtin:${t.id}`, t.settings)}
              {copy(t.name, t.settings)}
            </Row>
          ))}
        </ul>
      </section>
      {renaming && <RenameDialog template={renaming} onClose={() => setRenaming(null)} onSaved={() => { setRenaming(null); onChanged(); }} />}
    </div>
  );
}
