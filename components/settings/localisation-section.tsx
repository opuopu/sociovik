'use client';

import { useEffect, useState } from 'react';
import { Globe } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { DATE_FORMATS, WEEK_STARTS, type CalendarSettings } from '@/lib/calendar-tools';
import { loadSettings, saveSettings } from '@/lib/calendar-data';
import { DEFAULT_LOCALISATION, LANGUAGES, formatStamp } from '@/lib/localisation';
import { setLocalisation } from '@/lib/use-localisation';

/** Date format, 12/24 h and first day of week. They are the calendar's settings, so both places always agree. */
export function LocalisationSection() {
  const { toast } = useToast();
  const [saved, setSaved] = useState<CalendarSettings | null>(null);
  const [draft, setDraft] = useState<CalendarSettings>(DEFAULT_LOCALISATION);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    loadSettings().then((s) => { const v = s ?? DEFAULT_LOCALISATION; setSaved(v); setDraft(v); });
  }, []);

  const changed = !!saved && JSON.stringify(saved) !== JSON.stringify(draft);

  const save = async () => {
    setBusy(true);
    const err = await saveSettings(draft);
    setBusy(false);
    if (err) { toast({ title: 'Could not save', description: err, variant: 'destructive' }); return; }
    setSaved(draft);
    setLocalisation(draft);
    toast({ title: 'Date and time settings saved', variant: 'success' });
  };

  return (
    <section className="grid grid-cols-1 gap-3 lg:grid-cols-3 lg:gap-6">
      <h2 className="flex items-center gap-2.5 self-start text-lg font-semibold leading-snug lg:pt-6">
        <Globe className="h-5 w-5 text-muted-foreground" aria-hidden="true" />Language and time
      </h2>
      <Card className="lg:col-span-2">
        <CardContent className="space-y-5 pt-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="loc-language">Language</Label>
              <Select value="en">
                <SelectTrigger id="loc-language"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {LANGUAGES.map((l) => (
                    <SelectItem key={l.value} value={l.value} disabled={!l.enabled}>{l.label}{l.enabled ? '' : ' (coming soon)'}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="loc-date">Date format</Label>
              <Select value={draft.dateFormat} onValueChange={(v) => setDraft({ ...draft, dateFormat: v as CalendarSettings['dateFormat'] })}>
                <SelectTrigger id="loc-date"><SelectValue /></SelectTrigger>
                <SelectContent>{DATE_FORMATS.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="loc-clock">Time format</Label>
              <Select value={draft.hour12 ? '12' : '24'} onValueChange={(v) => setDraft({ ...draft, hour12: v === '12' })}>
                <SelectTrigger id="loc-clock"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="12">12 hour (2:05 PM)</SelectItem>
                  <SelectItem value="24">24 hour (14:05)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="loc-week">First day of the week</Label>
              <Select value={String(draft.weekStart)} onValueChange={(v) => setDraft({ ...draft, weekStart: Number(v) as CalendarSettings['weekStart'] })}>
                <SelectTrigger id="loc-week"><SelectValue /></SelectTrigger>
                <SelectContent>{WEEK_STARTS.map((w) => <SelectItem key={w.value} value={String(w.value)}>{w.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">Example: {formatStamp('2027-01-05T14:05:00Z', { ...draft, timeZone: 'UTC' })}. The same settings apply in the calendar.</p>
          <Button className="w-full sm:w-auto" pending={busy} disabled={busy || !changed} onClick={save}>Save</Button>
        </CardContent>
      </Card>
    </section>
  );
}
