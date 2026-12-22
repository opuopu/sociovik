'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import {
  browserZone, COMMON_ZONES, DATE_FORMATS, HOLIDAY_COUNTRIES, noteProblem, WEEK_STARTS, type CalendarNote, type CalendarSettings,
} from '@/lib/calendar-tools';

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="text-sm font-semibold text-foreground">{label}</label>
      {children}
    </div>
  );
}

/** Settings of the calendar, saved per person. */
export function CalendarSettingsDialog({ value, onClose }: { value: CalendarSettings; onClose: (next: CalendarSettings | null) => Promise<string | null> | void }) {
  const [draft, setDraft] = useState<CalendarSettings>(value);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const zones = Array.from(new Set([browserZone(), ...COMMON_ZONES, ...(value.timeZone ? [value.timeZone] : [])]));
  const set = <K extends keyof CalendarSettings>(k: K, v: CalendarSettings[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const save = async () => {
    setSaving(true);
    const err = await onClose(draft);
    setSaving(false);
    if (err) setError(err);
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(null); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Calendar settings</DialogTitle>
          <DialogDescription>These settings are saved for you only.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label="Date format">
            <Select value={draft.dateFormat} onValueChange={(v) => set('dateFormat', v as CalendarSettings['dateFormat'])}>
              <SelectTrigger aria-label="Date format" className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent>{DATE_FORMATS.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Time format">
            <Segmented label="Time format">
              <button type="button" aria-pressed={draft.hour12} onClick={() => set('hour12', true)} className={segmentItem(draft.hour12)}>12 hour</button>
              <button type="button" aria-pressed={!draft.hour12} onClick={() => set('hour12', false)} className={segmentItem(!draft.hour12)}>24 hour</button>
            </Segmented>
          </Field>
          <Field label="First day of the week">
            <Select value={String(draft.weekStart)} onValueChange={(v) => set('weekStart', Number(v) as CalendarSettings['weekStart'])}>
              <SelectTrigger aria-label="First day of the week" className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent>{WEEK_STARTS.map((d) => <SelectItem key={d.value} value={String(d.value)}>{d.label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Time zone">
            <Select value={draft.timeZone || browserZone()} onValueChange={(v) => set('timeZone', v === browserZone() ? '' : v)}>
              <SelectTrigger aria-label="Time zone" className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent>{zones.map((z) => <SelectItem key={z} value={z}>{z.replace(/_/g, ' ')}{z === browserZone() ? ' (this device)' : ''}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Holidays">
            <Select value={draft.holidayCountry} onValueChange={(v) => set('holidayCountry', v as CalendarSettings['holidayCountry'])}>
              <SelectTrigger aria-label="Holiday country" className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent>{HOLIDAY_COUNTRIES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <label className="flex min-h-10 cursor-pointer items-start gap-3 text-sm text-foreground">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 rounded border-input accent-primary" checked={draft.confirmDrag} onChange={(e) => set('confirmDrag', e.target.checked)} />
            <span><span className="font-semibold">Ask before moving a post</span><br /><span className="text-muted-foreground">Show a confirmation when you drag a post to another day.</span></span>
          </label>
        </div>
        {error && <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onClose(null)} disabled={saving}>Cancel</Button>
          <Button onClick={save} pending={saving} disabled={saving}>Save settings</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Create or edit a dated note. `onSave` and `onDelete` return an error text or null. */
export function NoteDialog({ note, date, canChange, onSave, onDelete, onClose }: {
  note: CalendarNote | null; date: string; canChange: boolean;
  onSave: (date: string, body: string) => Promise<string | null>; onDelete: () => Promise<string | null>; onClose: () => void;
}) {
  const [day, setDay] = useState(note?.note_date ?? date);
  const [body, setBody] = useState(note?.body ?? '');
  const [working, setWorking] = useState<'save' | 'delete' | null>(null);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => { setDay(note?.note_date ?? date); setBody(note?.body ?? ''); }, [note, date]);
  const run = async (kind: 'save' | 'delete') => {
    if (kind === 'save') { const bad = noteProblem(body, day); if (bad) { setError(bad); return; } }
    setWorking(kind);
    const err = kind === 'save' ? await onSave(day, body) : await onDelete();
    setWorking(null);
    if (err) { setError(err); setConfirmDelete(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !working) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{note ? (canChange ? 'Edit note' : 'Note') : 'Add a note'}</DialogTitle>
          <DialogDescription>A note is shown on its day for everyone who uses this calendar.</DialogDescription>
        </DialogHeader>
        <Field label="Date" htmlFor="note-date">
          <input id="note-date" type="date" value={day} disabled={!canChange} onChange={(e) => { setDay(e.target.value); setError(''); }}
            className="h-11 w-full rounded-lg border border-input bg-background px-3 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 sm:text-sm" />
        </Field>
        <Field label="Note" htmlFor="note-body">
          <Textarea id="note-body" value={body} disabled={!canChange} maxLength={500} onChange={(e) => { setBody(e.target.value); setError(''); }} className="min-h-[110px] text-base sm:text-sm" />
          <p className="text-right text-xs tabular-nums text-muted-foreground">{body.length}/500</p>
        </Field>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {confirmDelete ? (
          <DialogFooter className="gap-2 sm:items-center sm:justify-between">
            <p role="alert" className="text-sm text-foreground">Delete this note for everyone?</p>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setConfirmDelete(false)} disabled={!!working}>Keep note</Button>
              <Button variant="destructive" onClick={() => run('delete')} pending={working === 'delete'} disabled={!!working}>Yes, delete</Button>
            </div>
          </DialogFooter>
        ) : (
        <DialogFooter className="gap-2 sm:justify-between">
          {note && canChange ? (
            <Button variant="ghost" className="text-destructive hover:bg-destructive-soft hover:text-destructive" onClick={() => setConfirmDelete(true)} disabled={!!working}>Delete note</Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={!!working}>{canChange ? 'Cancel' : 'Close'}</Button>
            {canChange && <Button onClick={() => run('save')} pending={working === 'save'} disabled={!!working}>Save note</Button>}
          </div>
        </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
