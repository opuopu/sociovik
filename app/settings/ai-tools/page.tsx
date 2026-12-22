'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, Copy, KeyRound, Plug, Plus } from 'lucide-react';
import { type ConnectedApp, disconnectApp, listConnectedApps } from '@/lib/mcp-oauth';
import { useWorkspace } from '@/lib/workspace-context';
import { useToast } from '@/hooks/use-toast';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { SkeletonList } from '@/components/ux/skeleton';
import { EmptyState, ErrorState } from '@/components/ux/states';
import {
  type AccessKey, type KeyScope, LIFETIMES, SCOPE_LABELS, createKey, keyState, listKeys, revokeKey, serverUrl, setupApps,
} from '@/lib/mcp-tokens';

const dateText = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function useCopy() {
  const { toast } = useToast();
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied((c) => (c === id ? null : c)), 2000);
    } catch {
      toast({ title: 'Could not copy', description: 'Select the text and copy it yourself.', variant: 'destructive' });
    }
  };
  return { copied, copy };
}

function CopyButton({ id, text, label, copied, onCopy }: { id: string; text: string; label: string; copied: string | null; onCopy: (id: string, text: string) => void }) {
  const done = copied === id;
  return (
    <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => onCopy(id, text)} aria-label={done ? `${label} copied` : `Copy ${label}`}>
      {done ? <Check className="mr-1.5 h-4 w-4" aria-hidden="true" /> : <Copy className="mr-1.5 h-4 w-4" aria-hidden="true" />}
      {done ? 'Copied' : 'Copy'}
    </Button>
  );
}

function CodeBox({ text }: { text: string }) {
  return (
    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-md border border-border bg-muted px-3 py-2 font-mono text-xs leading-relaxed text-foreground">
      {text}
    </pre>
  );
}

export default function AiToolsPage() {
  const { workspace, workspaces, role, permissions } = useWorkspace();
  const { toast } = useToast();
  const workspaceId = workspace?.id;
  const url = useMemo(() => serverUrl(), []);
  const { copied, copy } = useCopy();

  const [keys, setKeys] = useState<AccessKey[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // Counts the times the form was opened, so each time starts empty.
  const [formRun, setFormRun] = useState(0);
  const [newKey, setNewKey] = useState<string | null>(null);
  // The "copy your key now" dialog. Open and content are kept apart so the text stays while it closes.
  const [keyOpen, setKeyOpen] = useState(false);
  const [shown, setShown] = useState<{ token: string; workspaceName: string; elsewhere: boolean } | null>(null);
  const [revoking, setRevoking] = useState<AccessKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState<ConnectedApp[] | null>(null);
  const [connectedError, setConnectedError] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState<ConnectedApp | null>(null);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setKeys(null); setError(null);
    const r = await listKeys(workspaceId);
    if (r.data === null) { setError(r.error); return; }
    setKeys(r.data);
  }, [workspaceId]);
  useEffect(() => { load(); }, [load]);
  // A key shown for one workspace is never shown for another.
  useEffect(() => { setNewKey(null); setKeyOpen(false); setCreating(false); }, [workspaceId]);

  const loadConnected = useCallback(async () => {
    if (!workspaceId) return;
    setConnected(null); setConnectedError(null);
    const r = await listConnectedApps(workspaceId);
    if (r.data === null) { setConnectedError(r.error); return; }
    setConnected(r.data);
  }, [workspaceId]);
  useEffect(() => { loadConnected(); }, [loadConnected]);

  const openForm = () => { setFormRun((n) => n + 1); setCreating(true); };
  const keyCreated = (token: string, forWorkspaceId: string) => {
    const elsewhere = forWorkspaceId !== workspaceId;
    setCreating(false);
    setShown({ token, workspaceName: workspaces.find((w) => w.id === forWorkspaceId)?.name ?? workspace?.name ?? 'this workspace', elsewhere });
    setKeyOpen(true);
    // The setup texts below are for the workspace on screen: fill in only a key that belongs to it.
    if (!elsewhere) { setNewKey(token); load(); }
  };

  const confirmDisconnect = async () => {
    if (!disconnecting) return;
    setBusy(true);
    const err = await disconnectApp(disconnecting.id);
    setBusy(false);
    if (err) { toast({ title: 'Could not disconnect the app', description: err, variant: 'destructive' }); return; }
    toast({ title: `${disconnecting.app_name} is disconnected`, variant: 'success' });
    setDisconnecting(null);
    loadConnected();
  };

  const apps = useMemo(() => setupApps(url, newKey ?? undefined), [url, newKey]);

  const confirmRevoke = async () => {
    if (!revoking) return;
    setBusy(true);
    const err = await revokeKey(revoking.id);
    setBusy(false);
    if (err) { toast({ title: 'Could not revoke the key', description: err, variant: 'destructive' }); return; }
    toast({ title: `${revoking.name} no longer works`, variant: 'success' });
    setRevoking(null);
    setNewKey(null); // never leave a possibly revoked key in the copyable setup texts
    load();
  };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="AI Tools"
        description="Connect ChatGPT, Claude, Zapier, n8n or any app that speaks MCP. They can read your posts and accounts, write drafts and schedule posts, with your rights."
        actions={<Button variant="ghost" asChild><Link href="/settings"><ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />Settings</Link></Button>}
      />

      {!workspaceId ? (
        <EmptyState icon={Plug} title="No workspace yet" description="Create or join a workspace to connect apps to it." />
      ) : (
        <div className="space-y-8">
          <section aria-labelledby="server-heading" className="space-y-3">
            <h2 id="server-heading" className="text-lg font-semibold">Server address</h2>
            <Card>
              <CardContent className="space-y-3 pt-6">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <code className="min-w-0 flex-1 break-all rounded-md border border-border bg-muted px-3 py-2 font-mono text-sm">{url}</code>
                  <CopyButton id="url" text={url} label="server address" copied={copied} onCopy={copy} />
                </div>
                <p className="text-sm text-muted-foreground">
                  ChatGPT and Claude sign in with your SocioVik account. Other apps use an access key. Either way an app works in one workspace only and never does more than you may do yourself.
                </p>
              </CardContent>
            </Card>
          </section>

          <section aria-labelledby="connected-heading" className="space-y-3">
            <div>
              <h2 id="connected-heading" className="text-lg font-semibold">Connected apps</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">Apps you signed in to SocioVik from, for {workspace?.name ?? 'this workspace'}.</p>
            </div>
            {connectedError ? (
              <ErrorState title="Could not load your connected apps" message={connectedError} onRetry={loadConnected} />
            ) : !connected ? (
              <SkeletonList count={1} />
            ) : connected.length === 0 ? (
              <Card><CardContent className="p-0">
                <EmptyState icon={Plug} title="No apps connected" description="Add SocioVik in ChatGPT or Claude with the server address above, then sign in when asked." />
              </CardContent></Card>
            ) : (
              <Card>
                <ul className="divide-y divide-border">
                  {connected.map((a) => (
                    <li key={a.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 space-y-1.5">
                        <p className="break-words font-medium">{a.app_name}</p>
                        {a.app_site && <p className="break-all text-xs text-muted-foreground">{a.app_site}</p>}
                        <div className="flex flex-wrap gap-1.5">
                          {a.scopes.map((sc) => <Badge key={sc} variant="info">{SCOPE_LABELS[sc] ?? sc}</Badge>)}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Connected {dateText(a.created_at)}{' · '}{a.last_used_at ? `Last used ${dateText(a.last_used_at)}` : 'Never used'}
                        </p>
                      </div>
                      <Button variant="outline" size="sm" className="w-full text-destructive sm:w-auto" onClick={() => setDisconnecting(a)}>
                        Disconnect
                      </Button>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </section>

          <section aria-labelledby="keys-heading" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="keys-heading" className="text-lg font-semibold">Access keys</h2>
              <Button onClick={openForm} className="w-full sm:w-auto">
                <Plus className="mr-2 h-4 w-4" aria-hidden="true" />Create key
              </Button>
            </div>
            {error ? (
              <ErrorState title="Could not load your keys" message={error} onRetry={load} />
            ) : !keys ? (
              <SkeletonList count={2} />
            ) : keys.length === 0 ? (
              <Card><CardContent className="p-0">
                <EmptyState icon={KeyRound} title="No keys yet" description="Create a key, then paste it into the app you want to connect." />
              </CardContent></Card>
            ) : (
              <Card>
                <ul className="divide-y divide-border">
                  {keys.map((k) => {
                    const state = keyState(k);
                    return (
                      <li key={k.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{k.name}</span>
                            <span className="font-mono text-xs text-muted-foreground">…{k.token_hint}</span>
                            {state !== 'active' && <Badge variant="neutral">{state === 'revoked' ? 'Revoked' : 'Expired'}</Badge>}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {k.scopes.map((s) => <Badge key={s} variant="info">{SCOPE_LABELS[s] ?? s}</Badge>)}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {state === 'revoked' && k.revoked_at ? `Revoked ${dateText(k.revoked_at)}` : `${state === 'expired' ? 'Expired' : 'Works until'} ${dateText(k.expires_at)}`}
                            {' · '}
                            {k.last_used_at ? `Last used ${dateText(k.last_used_at)}` : 'Never used'}
                          </p>
                        </div>
                        {state === 'active' && (
                          <Button variant="outline" size="sm" className="w-full text-destructive sm:w-auto" onClick={() => setRevoking(k)}>
                            Revoke
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Card>
            )}
          </section>

          <section aria-labelledby="apps-heading" className="space-y-3">
            <div>
              <h2 id="apps-heading" className="text-lg font-semibold">Set up an app</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {newKey ? 'Your new key is filled in below until you leave this page.' : 'Where a text shows YOUR_KEY, replace it with a key you created.'}
              </p>
            </div>
            <Card>
              <Accordion type="single" collapsible className="px-4">
                {apps.map((app) => (
                  <AccordionItem key={app.id} value={app.id} className="last:border-b-0">
                    <AccordionTrigger className="text-left font-medium">
                      <span className="flex flex-wrap items-center gap-2">
                        {app.name}
                        <Badge variant="neutral">{app.auth === 'sign-in' ? 'Sign in' : 'Access key'}</Badge>
                      </span>
                    </AccordionTrigger>
                    <AccordionContent className="space-y-3">
                      <ol className="list-decimal space-y-1 pl-5 text-sm">
                        {app.steps.map((s) => <li key={s}>{s}</li>)}
                      </ol>
                      {app.snippet && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium">{app.snippet.label}</span>
                            <CopyButton id={`app-${app.id}`} text={app.snippet.text} label={`${app.name} ${app.snippet.label}`} copied={copied} onCopy={copy} />
                          </div>
                          <CodeBox text={app.snippet.text} />
                        </div>
                      )}
                      {app.withKey && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium">{app.withKey.label}</span>
                            <CopyButton id={`app-key-${app.id}`} text={app.withKey.text} label={`${app.name} command with a key`} copied={copied} onCopy={copy} />
                          </div>
                          <CodeBox text={app.withKey.text} />
                        </div>
                      )}
                      {app.legacyLink && (
                        <div className="space-y-1.5 rounded-md border border-border p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                              Link with your key
                              <Badge variant="warning">Legacy</Badge>
                            </span>
                            <CopyButton id={`app-link-${app.id}`} text={app.legacyLink} label={`${app.name} link with your key`} copied={copied} onCopy={copy} />
                          </div>
                          <CodeBox text={app.legacyLink} />
                          <p className="text-xs text-muted-foreground">
                            The old way, for apps that cannot sign in: paste this as the server address and choose no authentication. The link contains your key and can end up in logs. Use sign-in where you can, treat the link like a password and revoke the key if it leaks.
                          </p>
                        </div>
                      )}
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </Card>
          </section>
        </div>
      )}

      {workspaceId && (
        <CreateKeyDialog
          key={formRun}
          open={creating}
          workspaces={workspaces.some((w) => w.id === workspaceId) ? workspaces : workspace ? [workspace] : []}
          currentWorkspaceId={workspaceId}
          canWriteHere={role !== 'client' || permissions.includes('publish')}
          onClose={() => setCreating(false)}
          onCreated={keyCreated}
        />
      )}

      {/* Shown once. Done, the X, Escape and a click outside all close it. */}
      <Dialog open={keyOpen} onOpenChange={setKeyOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Copy your key now</DialogTitle>
            <DialogDescription>You will not see it again. If you lose it, revoke it and create a new one.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <code className="block break-all rounded-md border border-border bg-muted px-3 py-2 font-mono text-sm" aria-label="Your new key">{shown?.token}</code>
            <CopyButton id="new-key" text={shown?.token ?? ''} label="key" copied={copied} onCopy={copy} />
            <p className="text-sm text-muted-foreground">
              This key works in {shown?.workspaceName}.{shown?.elsewhere ? ' Switch to that workspace to see it in the list.' : ''}
            </p>
          </div>
          <DialogFooter>
            <Button type="button" className="w-full sm:w-auto" onClick={() => setKeyOpen(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!disconnecting} onOpenChange={(o) => { if (!o && !busy) setDisconnecting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {disconnecting?.app_name}?</AlertDialogTitle>
            <AlertDialogDescription>The app stops working at once. To use it again, sign in from the app again.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); confirmDisconnect(); }} disabled={busy}
              className="bg-destructive text-destructive-foreground hover:bg-destructive-hover">
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!revoking} onOpenChange={(o) => { if (!o && !busy) setRevoking(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke {revoking?.name}?</AlertDialogTitle>
            <AlertDialogDescription>Apps using this key stop working at once. This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); confirmRevoke(); }} disabled={busy}
              className="bg-destructive text-destructive-foreground hover:bg-destructive-hover">
              Revoke key
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageContainer>
  );
}

interface WorkspaceChoice { id: string; name: string }

// The form only. The key itself is shown by the page, in its own dialog, after this one has closed.
function CreateKeyDialog({ open, workspaces, currentWorkspaceId, canWriteHere, onClose, onCreated }: {
  open: boolean; workspaces: WorkspaceChoice[]; currentWorkspaceId: string; canWriteHere: boolean;
  onClose: () => void; onCreated: (token: string, workspaceId: string) => void;
}) {
  const [name, setName] = useState('');
  const [workspaceId, setWorkspaceId] = useState(currentWorkspaceId);
  const [scopes, setScopes] = useState<KeyScope[]>(['read']);
  const [days, setDays] = useState('90');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Rights are known here only for the workspace on screen. For another one the database decides.
  const here = workspaceId === currentWorkspaceId;
  const canWrite = here ? canWriteHere : true;
  const toggle = (s: KeyScope, on: boolean) => setScopes((cur) => (on ? [...cur, s] : cur.filter((x) => x !== s)));
  const pickWorkspace = (id: string) => {
    setWorkspaceId(id);
    setError(null);
    if (id === currentWorkspaceId && !canWriteHere) setScopes(['read']);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!name.trim()) { setError('Give the key a name'); return; }
    setBusy(true); setError(null);
    let r: Awaited<ReturnType<typeof createKey>>;
    try {
      r = await createKey(workspaceId, name, scopes, Number(days));
    } catch {
      r = { data: null, error: 'Could not create the key. Check your connection and try again.' };
    }
    setBusy(false);
    if (r.data === null) { setError(r.error); return; }
    onCreated(r.data.token, workspaceId);
  };

  return (
    // While the key is being made the form stays, so the key is never made without being shown.
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Create an access key</DialogTitle>
            <DialogDescription>The key acts as you, in one workspace only.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="key-name">Name</Label>
            <Input id="key-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="For example: Zapier" autoFocus />
          </div>
          {workspaces.length > 1 && (
            <div className="space-y-2">
              <Label htmlFor="key-workspace">Workspace</Label>
              <Select value={workspaceId} onValueChange={pickWorkspace} disabled={busy}>
                <SelectTrigger id="key-workspace"><SelectValue /></SelectTrigger>
                <SelectContent>{workspaces.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          <fieldset className="space-y-2.5">
            <legend className="mb-1 text-sm font-medium">What the key may do</legend>
            <div className="flex items-start gap-2.5">
              <Checkbox id="scope-read" checked disabled />
              <Label htmlFor="scope-read" className="font-normal leading-snug">Read accounts, posts, queue times and analytics<span className="block text-xs text-muted-foreground">Always on</span></Label>
            </div>
            <div className="flex items-start gap-2.5">
              <Checkbox id="scope-drafts" checked={scopes.includes('write_drafts')} disabled={!canWrite} onCheckedChange={(v) => toggle('write_drafts', v === true)} />
              <Label htmlFor="scope-drafts" className="font-normal leading-snug">Write drafts</Label>
            </div>
            <div className="flex items-start gap-2.5">
              <Checkbox id="scope-schedule" checked={scopes.includes('schedule')} disabled={!canWrite} onCheckedChange={(v) => toggle('schedule', v === true)} />
              <Label htmlFor="scope-schedule" className="font-normal leading-snug">
                Schedule posts
                <span className="block text-xs text-muted-foreground">Only for a later time, never at once. Posts that need approval are sent for approval.</span>
              </Label>
            </div>
            {!canWrite && <p className="text-xs text-muted-foreground">You may create read keys only.</p>}
            {!here && <p className="text-xs text-muted-foreground">Writing works only if you may write posts in that workspace.</p>}
          </fieldset>
          <div className="space-y-2 sm:max-w-xs">
            <Label htmlFor="key-life">Works for</Label>
            <Select value={days} onValueChange={setDays}>
              <SelectTrigger id="key-life"><SelectValue /></SelectTrigger>
              <SelectContent>{LIFETIMES.map((l) => <SelectItem key={l.days} value={String(l.days)}>{l.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" pending={busy} disabled={busy}>Create key</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
