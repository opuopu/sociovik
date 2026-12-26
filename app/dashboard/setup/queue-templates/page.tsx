'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RouteGuard } from '@/components/route-guard';
import { useWorkspace } from '@/lib/workspace-context';
import { roleCanPublish } from '@/lib/permissions';
import { listAllWorkspaceAccounts, type WorkspaceAccount } from '@/lib/team-access';
import {
  WEEKDAYS, TIME_RE, addTime, removeTime, slotsOfDay, timeLabel, weeklySummary,
  listQueueTemplates, saveQueueTemplate, setDefaultQueueTemplate, deleteQueueTemplate, setTemplateAccounts,
  type QueueTemplate, type TemplateSlot,
} from '@/lib/queue-templates';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { PlatformIcon } from '@/components/marketing/platforms';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { Spinner } from '@/components/ux/spinner';
import { useToast } from '@/hooks/use-toast';
import { CalendarClock, Plus, Pencil, Trash2, Search, Star, Users, X, Clock } from 'lucide-react';

export default function QueueTemplatesPage() {
  return (
    <RouteGuard require="create_content">
      <QueueTemplates />
    </RouteGuard>
  );
}

function QueueTemplates() {
  const { workspace, role } = useWorkspace();
  const { toast } = useToast();
  const canEdit = roleCanPublish(role);

  const [templates, setTemplates] = useState<QueueTemplate[]>([]);
  const [accounts, setAccounts] = useState<WorkspaceAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<QueueTemplate | 'new' | null>(null);
  const [assigning, setAssigning] = useState<QueueTemplate | null>(null);
  const [deleting, setDeleting] = useState<QueueTemplate | null>(null);

  const load = useCallback(async () => {
    if (!workspace) return;
    setLoading(true);
    const [t, a] = await Promise.all([listQueueTemplates(workspace.id), listAllWorkspaceAccounts(workspace.id)]);
    if (t.error) setError(t.error);
    else { setError(null); setTemplates(t.templates); }
    setAccounts(a.accounts.filter((x) => x.is_active !== false && x.platform !== 'whatsapp'));
    setLoading(false);
  }, [workspace]);

  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? templates.filter((t) => t.name.toLowerCase().includes(q)) : templates;
  }, [templates, search]);

  const makeDefault = async (t: QueueTemplate) => {
    const err = await setDefaultQueueTemplate(t.id);
    if (err) toast({ title: 'Could not set the default', description: err, variant: 'destructive' });
    else toast({ title: `${t.name} is now the default`, variant: 'success' });
    load();
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    const err = await deleteQueueTemplate(deleting.id);
    if (err) toast({ title: 'Could not delete', description: err, variant: 'destructive' });
    else toast({ title: 'Template deleted', description: 'Posts already in the queue keep their times.', variant: 'success' });
    setDeleting(null);
    load();
  };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Queue templates"
        description="A weekly schedule of posting times. Posts added to the queue take the next free time of the template their account uses. Times are in the workspace time zone."
        actions={canEdit ? <Button onClick={() => setEditing('new')}><Plus className="mr-1.5 h-4 w-4" />New template</Button> : undefined}
      />

      {loading ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : error ? (
        <ErrorState title="Could not load templates" message={error} onRetry={load} />
      ) : templates.length === 0 ? (
        <EmptyState icon={CalendarClock} title="No queue templates yet"
          description={canEdit ? 'Create a template to choose when queued posts go out.' : 'An admin or manager can create a template.'}
          actionLabel={canEdit ? 'Create template' : undefined} onAction={canEdit ? () => setEditing('new') : undefined} />
      ) : (
        <div className="space-y-4">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input aria-label="Search templates" placeholder="Search templates" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {shown.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No template matches “{search}”.</p>
          ) : (
            <ul className="grid gap-3">
              {shown.map((t) => (
                <li key={t.id} className="rounded-xl border border-border/70 bg-card p-4 shadow-card">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="break-words text-base font-semibold text-foreground">{t.name}</h2>
                        {t.is_default && <Badge variant="secondary">Default</Badge>}
                      </div>
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        {weeklySummary(t.slots)} · {t.account_ids.length} {t.account_ids.length === 1 ? 'account' : 'accounts'}
                        {t.is_default && ' · also used by accounts without a template'}
                      </p>
                    </div>
                    {canEdit && (
                      <div className="flex flex-wrap gap-2">
                        {!t.is_default && <Button variant="outline" size="sm" onClick={() => makeDefault(t)}><Star className="mr-1.5 h-4 w-4" />Set default</Button>}
                        <Button variant="outline" size="sm" onClick={() => setAssigning(t)}><Users className="mr-1.5 h-4 w-4" />Accounts</Button>
                        <Button variant="outline" size="sm" onClick={() => setEditing(t)}><Pencil className="mr-1.5 h-4 w-4" />Edit</Button>
                        <Button variant="outline" size="sm" aria-label={`Delete ${t.name}`} onClick={() => setDeleting(t)}><Trash2 className="h-4 w-4" /></Button>
                      </div>
                    )}
                  </div>
                  <WeekPreview slots={t.slots} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {editing && workspace && (
        <TemplateDialog
          workspaceId={workspace.id}
          template={editing === 'new' ? null : editing}
          isFirst={templates.length === 0}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
      {assigning && (
        <AssignDialog template={assigning} templates={templates} accounts={accounts}
          onClose={() => setAssigning(null)} onSaved={() => { setAssigning(null); load(); }} />
      )}
      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Its accounts will use the default template. Posts already in the queue keep their times.
              {deleting?.is_default && templates.length > 1 && ' This is the default: set another template as the default first.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageContainer>
  );
}

function WeekPreview({ slots }: { slots: TemplateSlot[] }) {
  if (slots.length === 0) return null;
  return (
    <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 text-sm min-[480px]:grid-cols-2 lg:grid-cols-4">
      {WEEKDAYS.map((d) => {
        const times = slotsOfDay(slots, d.n);
        if (times.length === 0) return null;
        return (
          <div key={d.n} className="flex gap-2">
            <dt className="w-9 shrink-0 font-semibold text-muted-foreground">{d.short}</dt>
            <dd className="text-foreground">{times.map((s) => timeLabel(s.time)).join(', ')}</dd>
          </div>
        );
      })}
    </dl>
  );
}

function TemplateDialog({ workspaceId, template, isFirst, onClose, onSaved }: {
  workspaceId: string; template: QueueTemplate | null; isFirst: boolean; onClose: () => void; onSaved: () => void;
}) {
  const { toast } = useToast();
  const [name, setName] = useState(template?.name ?? '');
  const [slots, setSlots] = useState<TemplateSlot[]>(template?.slots ?? []);
  const [isDefault, setIsDefault] = useState(template?.is_default ?? isFirst);
  const [time, setTime] = useState('09:00');
  const [days, setDays] = useState<number[]>([]);
  const [nameError, setNameError] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const toggleDay = (n: number) => setDays((d) => d.includes(n) ? d.filter((x) => x !== n) : [...d, n]);
  const add = () => {
    if (!TIME_RE.test(time)) { toast({ title: 'Choose a time', variant: 'destructive' }); return; }
    if (days.length === 0) { toast({ title: 'Choose at least one day', variant: 'destructive' }); return; }
    setSlots((s) => addTime(s, days, time));
  };

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (saving) return;
    if (!name.trim()) { setNameError('Name is required'); nameRef.current?.focus(); return; }
    setSaving(true);
    const r = await saveQueueTemplate(template?.id ?? null, workspaceId, name, slots, isDefault && !template?.is_default);
    setSaving(false);
    if (r.error) { toast({ title: 'Could not save', description: r.error, variant: 'destructive' }); return; }
    toast({ title: 'Template saved', variant: 'success' });
    onSaved();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{template ? 'Edit template' : 'New template'}</DialogTitle>
          <DialogDescription>Add a time to one or more days. Queued posts take the next free time.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} noValidate className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="qt-name">Name</Label>
            <Input id="qt-name" ref={nameRef} value={name} maxLength={60} onChange={(e) => { setName(e.target.value); setNameError(''); }} placeholder="Weekday mornings"
              aria-invalid={!!nameError} aria-describedby={nameError ? 'qt-name-err' : undefined} />
            {nameError && <p id="qt-name-err" role="alert" className="text-xs text-destructive">{nameError}</p>}
          </div>

          <fieldset className="space-y-3 rounded-xl border border-border/70 p-3">
            <legend className="px-1 text-sm font-semibold">Add a time</legend>
            <p className="text-xs text-muted-foreground">Tick the days, pick a time, then press Add time.</p>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {WEEKDAYS.map((d) => (
                <label key={d.n} className="flex items-center gap-1.5 text-sm">
                  <Checkbox checked={days.includes(d.n)} onCheckedChange={() => toggleDay(d.n)} aria-label={d.long} />{d.short}
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="qt-time">Time</Label>
                <Input id="qt-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} className="w-36"
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
              </div>
              <Button type="button" onClick={add}><Plus className="mr-1.5 h-4 w-4" />Add time</Button>
            </div>
          </fieldset>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Weekly schedule · {slots.length} {slots.length === 1 ? 'time' : 'times'}</h3>
              {slots.length > 0 && (
                confirmClear
                  ? <span className="flex items-center gap-2 text-sm">Remove all times?
                      <Button type="button" size="sm" variant="outline" onClick={() => { setSlots([]); setConfirmClear(false); }}>Yes, clear</Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmClear(false)}>No</Button></span>
                  : <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmClear(true)}>Clear schedule</Button>
              )}
            </div>
            <div className="divide-y divide-border/70 rounded-xl border border-border/70">
              {WEEKDAYS.map((d) => {
                const times = slotsOfDay(slots, d.n);
                return (
                  <div key={d.n} className="flex flex-col gap-1.5 px-3 py-2 sm:flex-row sm:items-center">
                    <span className="w-24 shrink-0 text-sm font-semibold text-foreground">{d.long}</span>
                    {times.length === 0 ? <span className="text-sm text-muted-foreground">No times</span> : (
                      <ul className="flex flex-wrap gap-1.5">
                        {times.map((s) => (
                          <li key={s.time} className="flex items-center gap-1 rounded-full bg-info-soft py-0.5 pl-2.5 pr-1 text-xs font-semibold text-info">
                            <Clock className="h-3 w-3" aria-hidden="true" />{timeLabel(s.time)}
                            <button type="button" aria-label={`Remove ${timeLabel(s.time)} on ${d.long}`}
                              className="flex h-10 w-10 items-center justify-center rounded-full sm:h-6 sm:w-6 hover:bg-background/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              onClick={() => setSlots((x) => removeTime(x, d.n, s.time))}><X className="h-3 w-3" /></button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={isDefault} disabled={!!template?.is_default} onCheckedChange={(v) => setIsDefault(v === true)} />
            Use as the default template{template?.is_default ? ' (already the default)' : ''}
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save template'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AssignDialog({ template, templates, accounts, onClose, onSaved }: {
  template: QueueTemplate; templates: QueueTemplate[]; accounts: WorkspaceAccount[]; onClose: () => void; onSaved: () => void;
}) {
  const { toast } = useToast();
  const [picked, setPicked] = useState<Set<string>>(new Set(template.account_ids));
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const otherOf = useMemo(() => {
    const m = new Map<string, string>();
    templates.filter((t) => t.id !== template.id).forEach((t) => t.account_ids.forEach((a) => m.set(a, t.name)));
    return m;
  }, [templates, template.id]);
  const q = search.trim().toLowerCase();
  const shown = accounts.filter((a) => !q || `${a.name ?? ''} ${a.username ?? ''} ${a.platform}`.toLowerCase().includes(q));

  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const save = async () => {
    setSaving(true);
    const err = await setTemplateAccounts(template.id, Array.from(picked));
    setSaving(false);
    if (err) { toast({ title: 'Could not assign accounts', description: err, variant: 'destructive' }); return; }
    toast({ title: 'Accounts updated', variant: 'success' });
    onSaved();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Accounts for “{template.name}”</DialogTitle>
          <DialogDescription>Queued posts of these accounts use this template. An account that is moved here leaves its old template.</DialogDescription>
        </DialogHeader>
        <Input aria-label="Search accounts" placeholder="Search accounts" value={search} onChange={(e) => setSearch(e.target.value)} />
        {accounts.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No connected accounts.</p> : (
          <ul className="max-h-80 divide-y divide-border/70 overflow-y-auto rounded-xl border border-border/70">
            {shown.map((a) => (
              <li key={a.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5">
                  <Checkbox checked={picked.has(a.id)} onCheckedChange={() => toggle(a.id)} />
                  <PlatformIcon platform={a.platform} className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">{a.name || a.username || a.platform}</span>
                    {otherOf.has(a.id) && picked.has(a.id) && <span className="block text-xs text-muted-foreground">Now on “{otherOf.get(a.id)}”</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
