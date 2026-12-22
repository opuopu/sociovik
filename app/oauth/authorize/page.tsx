'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plug, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { guardDecision } from '@/lib/mfa';
import { serverUrl, SCOPE_LABELS } from '@/lib/mcp-tokens';
import { type Ask, type AskScope, offeredScopes, readAsk, returnPlace, returnUrl } from '@/lib/mcp-oauth-ask';
import { approve, consentInfo, type ConsentInfo } from '@/lib/mcp-oauth';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ux/spinner';

// The page where a signed-in person allows an app (ChatGPT, Claude, ...) to use SocioVik (ADR-035).
// The app gets a code only after a click on Allow here. A wrong request is explained on this page;
// nobody is sent to the app's return address unless the database knows that address for that app.

const SCOPE_HELP: Record<AskScope, string> = {
  read: 'See your accounts, posts, queue times and analytics.',
  write_drafts: 'Save drafts for you to check.',
  schedule: 'Schedule posts for a later time, never at once. Posts that need approval are sent for approval.',
};

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main id="main-content" className="flex min-h-screen items-center justify-center bg-muted px-4 py-8 supports-[min-height:100dvh]:min-h-[100dvh]">
      <div className="w-full max-w-md">
        <p className="mb-4 text-center text-lg font-semibold text-foreground">SocioVik</p>
        <Card>
          <CardContent className="space-y-5 p-5 sm:p-6">{children}</CardContent>
        </Card>
      </div>
    </main>
  );
}

function Problem({ title, text }: { title: string; text: string }) {
  return (
    <Shell>
      <div className="space-y-2 text-center" role="alert">
        <ShieldAlert className="mx-auto h-8 w-8 text-destructive" aria-hidden="true" />
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{text}</p>
        <p className="text-sm text-muted-foreground">Nothing was shared. You can close this page.</p>
      </div>
    </Shell>
  );
}

export default function AuthorizePage() {
  const { user, loading, aal, aalSettledFor } = useAuth();
  const router = useRouter();
  const decision = guardDecision({ loading, userId: user?.id ?? null, aalFor: aalSettledFor, aal });

  // The request is read once, in the browser. A page shown inside another site is refused.
  const [request, setRequest] = useState<ReturnType<typeof readAsk> | null>(null);
  const [framed, setFramed] = useState(false);
  useEffect(() => {
    if (window.top !== window.self) { setFramed(true); return; }
    setRequest(readAsk(window.location.search, serverUrl()));
  }, []);
  const ask: Ask | null = request?.ask ?? null;
  const place = useMemo(() => (ask ? returnPlace(ask.redirectUri) : null), [ask]);

  useEffect(() => {
    if (decision !== 'login' && decision !== 'code') return;
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    router.replace(decision === 'login' ? `/login?next=${next}` : `/login?step=code&next=${next}`);
  }, [decision, router]);

  const [info, setInfo] = useState<ConsentInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [workspaceId, setWorkspaceId] = useState('');
  const [ticked, setTicked] = useState<AskScope[]>(['read']);
  const [busy, setBusy] = useState<'allow' | 'deny' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  const userId = user?.id ?? null;
  useEffect(() => {
    if (decision !== 'allow' || !ask || !userId) return;
    let stale = false;
    setInfo(null); setLoadError(null);
    consentInfo(ask).then((r) => {
      if (stale) return;
      if (r.data === null) { setLoadError(r.error); return; }
      setInfo(r.data);
      setWorkspaceId(r.data.workspaces[0]?.id ?? '');
    });
    return () => { stale = true; };
  }, [decision, ask, userId]);

  const workspace = info?.workspaces.find((w) => w.id === workspaceId) ?? null;
  const canWrite = workspace?.can_write ?? false;
  const offer = useMemo(() => offeredScopes(ask?.scopes ?? null, canWrite), [ask, canWrite]);
  // Another workspace can mean other rights: start again from what may be ticked there.
  useEffect(() => { setTicked(offer.ticked); }, [offer]);

  if (framed) return <Problem title="This page cannot be shown here" text="Open it in its own browser tab to connect an app." />;
  if (!request || decision === 'wait' || decision === 'login' || decision === 'code') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted">
        <Spinner className="h-8 w-8" label="Loading" />
      </div>
    );
  }
  if (!ask) return <Problem title="This app cannot be connected" text={request.problem ?? 'The request is not complete.'} />;
  if (!place) return <Problem title="This app cannot be connected" text="The app gave a return address SocioVik does not send people to." />;
  if (loadError) return <Problem title="This app cannot be connected" text={`${loadError}.`} />;
  if (!info) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted">
        <Spinner className="h-8 w-8" label="Loading" />
      </div>
    );
  }
  if (leaving) {
    return (
      <Shell>
        <div className="space-y-2 text-center" role="status">
          <Spinner className="mx-auto h-6 w-6" label="Going back" />
          <p className="text-sm text-muted-foreground">Going back to {info.name}. You can close this page if nothing happens.</p>
        </div>
      </Shell>
    );
  }
  if (info.workspaces.length === 0) {
    return <Problem title="No workspace yet" text="Create or join a workspace in SocioVik first, then connect the app again." />;
  }

  const goBack = (answer: { code: string } | { error: 'access_denied' }) => {
    const target = returnUrl(ask.redirectUri, answer, ask.state);
    if (!target) { setError('The app gave a return address SocioVik does not send people to.'); setBusy(null); return; }
    setLeaving(true);
    window.location.assign(target);
  };
  const allow = async () => {
    if (!workspace) return;
    setBusy('allow'); setError(null);
    const scopes = offer.offered.filter((s) => s === 'read' || ticked.includes(s));
    const r = await approve(ask, workspace.id, scopes);
    if (r.data === null) { setError(r.error); setBusy(null); return; }
    goBack({ code: r.data });
  };
  const deny = () => { setBusy('deny'); goBack({ error: 'access_denied' }); };
  const toggle = (s: AskScope, on: boolean) => setTicked((cur) => (on ? Array.from(new Set([...cur, s])) : cur.filter((x) => x !== s)));

  return (
    <Shell>
      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <Plug className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          <h1 className="min-w-0 break-words text-lg font-semibold">Connect {info.name} to SocioVik?</h1>
        </div>
        <p className="text-sm text-muted-foreground">
          {info.name} will act as you in one workspace. It can never do more than you may do yourself, and it cannot publish at once.
        </p>
      </div>

      <div className="rounded-md border border-border bg-muted px-3 py-2.5 text-sm">
        <p className="text-muted-foreground">After you choose, you go back to</p>
        <p className="break-all font-mono font-medium text-foreground">{place.label}</p>
        <p className="mt-1.5 text-xs text-muted-foreground">
          {place.local
            ? 'This is an app on your own computer. Continue only if you started this yourself, a moment ago.'
            : `Continue only if you started this yourself and this address belongs to ${info.name}.`}
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="oauth-workspace">Workspace</Label>
        {info.workspaces.length === 1 ? (
          <p id="oauth-workspace" className="text-sm font-medium">{info.workspaces[0].name}</p>
        ) : (
          <Select value={workspaceId} onValueChange={setWorkspaceId} disabled={busy !== null}>
            <SelectTrigger id="oauth-workspace"><SelectValue placeholder="Choose a workspace" /></SelectTrigger>
            <SelectContent>
              {info.workspaces.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>

      <fieldset className="space-y-2.5">
        <legend className="mb-1 text-sm font-medium">What {info.name} may do</legend>
        {offer.offered.map((s) => (
          <div key={s} className="flex items-start gap-2.5">
            <Checkbox id={`oauth-scope-${s}`} checked={s === 'read' || ticked.includes(s)} disabled={s === 'read' || busy !== null}
              onCheckedChange={(v) => toggle(s, v === true)} />
            <Label htmlFor={`oauth-scope-${s}`} className="font-normal leading-snug">
              {SCOPE_LABELS[s]}
              <span className="block text-xs text-muted-foreground">{SCOPE_HELP[s]}{s === 'read' ? ' Always on.' : ''}</span>
            </Label>
          </div>
        ))}
        {!canWrite && <p className="text-xs text-muted-foreground">You may not write posts in this workspace, so the app can only read.</p>}
      </fieldset>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={deny} disabled={busy !== null}>Cancel</Button>
        <Button type="button" onClick={allow} pending={busy === 'allow'} disabled={busy !== null || !workspace}>Allow</Button>
      </div>

      <p className="text-xs text-muted-foreground">
        Signed in as {user?.email ?? 'your account'}. You can disconnect the app at any time in Settings &gt; AI Tools.
      </p>
    </Shell>
  );
}
