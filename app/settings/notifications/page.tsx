'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Bell } from 'lucide-react';
import { useWorkspace } from '@/lib/workspace-context';
import { useToast } from '@/hooks/use-toast';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { SkeletonList } from '@/components/ux/skeleton';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { CHANNELS, DEFAULT_PREFS, GROUPS, type Channel, type Frequency, type GroupKey, type GroupPrefs, type NotificationPrefs } from '@/lib/notification-prefs';
import { loadPrefs, savePrefs } from '@/lib/notification-prefs-data';

const REVIEW_SWITCHES: { key: 'seeking_approval' | 'sent_back' | 'mentions'; label: string }[] = [
  { key: 'seeking_approval', label: 'A post is seeking my approval' },
  { key: 'sent_back', label: 'A post was sent back for correction' },
  { key: 'mentions', label: 'A post has mentions' },
];

export default function NotificationSettingsPage() {
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const workspaceId = workspace?.id;
  const [saved, setSaved] = useState<NotificationPrefs | null>(null);
  const [draft, setDraft] = useState<NotificationPrefs>(DEFAULT_PREFS);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setSaved(null); setError(null);
    const r = await loadPrefs(workspaceId);
    if (r.error) { setError(r.error); return; }
    setSaved(r.prefs); setDraft(r.prefs);
  }, [workspaceId]);
  useEffect(() => { load(); }, [load]);

  const set = (key: GroupKey, patch: Partial<GroupPrefs>) => setDraft((d) => ({ ...d, [key]: { ...d[key], ...patch } }));
  const changed = !!saved && JSON.stringify(saved) !== JSON.stringify(draft);

  const save = async () => {
    if (!workspaceId) return;
    setBusy(true);
    const err = await savePrefs(workspaceId, draft);
    setBusy(false);
    if (err) { toast({ title: 'Could not save', description: err, variant: 'destructive' }); return; }
    setSaved(draft);
    toast({ title: 'Notification settings saved', variant: 'success' });
  };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Notification settings"
        description={workspace ? `For ${workspace.name}. Each workspace has its own settings.` : 'Choose what you hear about.'}
        actions={<Button variant="ghost" asChild><Link href="/settings"><ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />Settings</Link></Button>}
      />
      {!workspaceId ? (
        <EmptyState icon={Bell} title="No workspace yet" description="Create or join a workspace to set up its notifications." />
      ) : error ? (
        <ErrorState title="Could not load your settings" message={error} onRetry={load} />
      ) : !saved ? (
        <SkeletonList count={5} />
      ) : (
        <div className="space-y-4">
          {GROUPS.map((g) => {
            const p = draft[g.key];
            const off = !p.on;
            return (
              <Card key={g.key}>
                <CardContent className="space-y-4 pt-6">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <Label htmlFor={`on-${g.key}`} className="text-base font-semibold">{g.title}</Label>
                      <p className="mt-0.5 text-sm text-muted-foreground">{g.text}</p>
                    </div>
                    <Switch id={`on-${g.key}`} checked={p.on} onCheckedChange={(v) => set(g.key, { on: v })} aria-label={`${g.title} notifications`} />
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor={`freq-${g.key}`}>How often</Label>
                      <Select value={p.frequency} onValueChange={(v) => set(g.key, { frequency: v as Frequency })} disabled={off || g.frequencies.length === 1}>
                        <SelectTrigger id={`freq-${g.key}`}><SelectValue /></SelectTrigger>
                        <SelectContent>{g.frequencies.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`chan-${g.key}`}>Where</Label>
                      <Select value={p.channel} onValueChange={(v) => set(g.key, { channel: v as Channel })} disabled={off}>
                        <SelectTrigger id={`chan-${g.key}`}><SelectValue /></SelectTrigger>
                        <SelectContent>{CHANNELS.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                  </div>

                  {g.key === 'account_disconnected' && (
                    <div className="space-y-2 sm:max-w-xs">
                      <Label htmlFor="reconnect">Reconnect reminders</Label>
                      <Select value={p.reconnect_reminder ?? 'none'} onValueChange={(v) => set(g.key, { reconnect_reminder: v as 'email' | 'none' })} disabled={off}>
                        <SelectTrigger id="reconnect"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="email">Email me</SelectItem>
                          <SelectItem value="none">None</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {g.key === 'pending_review' && (
                    <div className="space-y-3 border-t border-border pt-4">
                      {REVIEW_SWITCHES.map((s) => (
                        <div key={s.key} className="flex items-center justify-between gap-4">
                          <Label htmlFor={`sw-${s.key}`} className="font-normal">{s.label}</Label>
                          <Switch id={`sw-${s.key}`} checked={p[s.key] !== false} onCheckedChange={(v) => set(g.key, { [s.key]: v })} disabled={off} />
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
          <p className="text-sm text-muted-foreground">
            In-app news always arrives straight away. How often applies to email: a summary is one email for everything in that time.
          </p>
          <div className="sticky bottom-0 -mx-1 flex justify-end bg-muted/90 px-1 py-3 backdrop-blur-sm">
            <Button className="w-full sm:w-auto" pending={busy} disabled={busy || !changed} onClick={save}>Save settings</Button>
          </div>
        </div>
      )}
    </PageContainer>
  );
}
