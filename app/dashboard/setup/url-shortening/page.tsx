'use client';

import { useCallback, useEffect, useState } from 'react';
import { useWorkspace } from '@/lib/workspace-context';
import {
  createShortLink, deleteShortLink, getShortLinkSettings, listShortLinks, saveShortLinkSettings,
  type ShortLink, type ShortLinkSettings,
} from '@/lib/short-links-data';
import { cleanExcluded, displayTarget, shortLinkUrl, SHORTEN_NETWORKS, urlProblem } from '@/lib/short-links';
import { canManageSetup } from '@/lib/setup-rules';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { Skeleton } from '@/components/ux/skeleton';
import { ConfirmDelete, SearchBox } from '@/components/publish/setup-parts';
import { Copy, Link2, Search, Trash2 } from 'lucide-react';

function SettingsCard({ workspaceId, canManage }: { workspaceId: string; canManage: boolean }) {
  const { toast } = useToast();
  const [settings, setSettings] = useState<ShortLinkSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    getShortLinkSettings(workspaceId).then((r) => { if (live) { setSettings(r.data); setError(r.error); } });
    return () => { live = false; };
  }, [workspaceId]);

  const save = async (next: ShortLinkSettings) => {
    const before = settings;
    setSettings(next);
    setSaving(true);
    const err = await saveShortLinkSettings(workspaceId, { ...next, excluded_platforms: cleanExcluded(next.excluded_platforms) });
    setSaving(false);
    if (err) { setSettings(before); toast({ title: 'Could not save', description: err, variant: 'destructive' }); }
    else toast({ title: 'Saved', variant: 'success' });
  };

  if (error) return <ErrorState title="Could not load the settings" message={error} />;
  if (!settings) return <Skeleton className="h-28 w-full" />;
  const toggleNetwork = (value: string, on: boolean) =>
    save({ ...settings, excluded_platforms: on ? [...settings.excluded_platforms, value] : settings.excluded_platforms.filter((x) => x !== value) });

  return (
    <section aria-labelledby="auto-title" className="rounded-xl border border-border/70 bg-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="auto-title" className="text-base font-semibold text-foreground">Shorten links in posts</h2>
          <p className="mt-1 text-sm text-muted-foreground">When a post goes out, every link in its text is replaced by a short link. UTM tags are kept.</p>
        </div>
        <Switch aria-labelledby="auto-title" checked={settings.auto_shorten} disabled={!canManage || saving}
          onCheckedChange={(on) => save({ ...settings, auto_shorten: on })} />
      </div>
      {settings.auto_shorten && (
        <fieldset className="mt-4" disabled={!canManage || saving}>
          <legend className="mb-2 text-sm font-semibold text-foreground">Leave links as they are on</legend>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
            {SHORTEN_NETWORKS.map((n) => {
              const id = `ex-${n.value}`;
              return (
                <label key={n.value} htmlFor={id} className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-foreground">
                  <Checkbox id={id} checked={settings.excluded_platforms.includes(n.value)} onCheckedChange={(v) => toggleNetwork(n.value, v === true)} />
                  {n.label}
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
      {!canManage && <p className="mt-3 text-sm text-muted-foreground">An admin or manager can change this.</p>}
    </section>
  );
}

export default function UrlShorteningPage() {
  const { workspace, role, isOwner } = useWorkspace();
  const { toast } = useToast();
  const workspaceId = workspace?.id;
  const canManage = canManageSetup(role, isOwner);
  const [rows, setRows] = useState<ShortLink[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [deleting, setDeleting] = useState<ShortLink | null>(null);
  const [url, setUrl] = useState('');
  const [urlError, setUrlError] = useState('');
  const [creating, setCreating] = useState(false);
  const origin = typeof window === 'undefined' ? '' : window.location.origin;

  useEffect(() => { const t = setTimeout(() => setQuery(search), 300); return () => clearTimeout(t); }, [search]);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    const r = await listShortLinks(workspaceId, query, 0);
    setError(r.error);
    if (r.data) { setRows(r.data.rows); setTotal(r.data.total); }
    setLoading(false);
  }, [workspaceId, query]);
  useEffect(() => { load(); }, [load]);

  const loadMore = async () => {
    if (!workspaceId) return;
    setMore(true);
    const r = await listShortLinks(workspaceId, query, rows.length);
    setMore(false);
    if (r.error) toast({ title: 'Could not load more', description: r.error, variant: 'destructive' });
    else if (r.data) { setRows((prev) => [...prev, ...r.data.rows]); setTotal(r.data.total); }
  };

  const copy = async (link: ShortLink) => {
    try {
      await navigator.clipboard.writeText(shortLinkUrl(origin, link.code));
      toast({ title: 'Link copied' });
    } catch {
      toast({ title: 'Could not copy', description: 'Select the link and copy it by hand.', variant: 'destructive' });
    }
  };

  const create = async () => {
    const bad = urlProblem(url);
    if (bad) { setUrlError(bad); return; }
    if (!workspaceId) return;
    setCreating(true);
    const r = await createShortLink(workspaceId, url);
    setCreating(false);
    if (r.error) { setUrlError(r.error); return; }
    setUrl('');
    toast({ title: 'Short link made', variant: 'success' });
    load();
  };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader title="URL shortening" description="Short links for your posts, with a click count for each." />
      <div className="space-y-6">
        {workspaceId && <SettingsCard workspaceId={workspaceId} canManage={canManage} />}

        <section aria-labelledby="new-title" className="rounded-xl border border-border/70 bg-card p-4 sm:p-5">
          <h2 id="new-title" className="text-base font-semibold text-foreground">Shorten a link</h2>
          <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); create(); }}>
            <div className="min-w-0 flex-1">
              <label htmlFor="long-url" className="sr-only">Link to shorten</label>
              <Input id="long-url" type="url" inputMode="url" value={url} placeholder="https://example.com/your-long-link" className="h-10"
                aria-invalid={!!urlError} aria-describedby={urlError ? 'long-url-error' : undefined}
                onChange={(e) => { setUrl(e.target.value); setUrlError(''); }} />
              {urlError && <p id="long-url-error" role="alert" className="mt-1.5 text-sm text-destructive">{urlError}</p>}
            </div>
            <Button type="submit" className="h-10" pending={creating} disabled={creating || !url.trim()}>Shorten</Button>
          </form>
        </section>

        <section aria-labelledby="list-title" className="space-y-4">
          <h2 id="list-title" className="text-base font-semibold text-foreground">Your links{!loading && !error && total > 0 ? ` (${total})` : ''}</h2>
          <SearchBox value={search} onChange={setSearch} label="Search links" />
          {loading ? (
            <div className="space-y-2"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
          ) : error ? (
            <ErrorState title="Could not load the links" message={error} onRetry={load} />
          ) : rows.length === 0 && !query.trim() ? (
            <EmptyState icon={Link2} title="No short links yet" description="Paste a link above, or turn on shortening and publish a post with a link." />
          ) : rows.length === 0 ? (
            <EmptyState icon={Search} title="No link matches" description="Try another word." />
          ) : (
            <>
              <ul className="space-y-2">
                {rows.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg-card p-3 sm:px-4">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground">{shortLinkUrl(origin, l.code).replace(/^https?:\/\//, '')}</p>
                      <p className="truncate text-sm text-muted-foreground" title={l.target_url}>{displayTarget(l.target_url)}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {new Date(l.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} by {l.created_by_name}
                      </p>
                    </div>
                    <p className="text-sm text-foreground" aria-label={`${l.clicks} clicks`}><span className="font-semibold">{l.clicks.toLocaleString('en-GB')}</span> {l.clicks === 1 ? 'click' : 'clicks'}</p>
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" className="h-10" onClick={() => copy(l)}><Copy className="mr-1.5 h-4 w-4" aria-hidden="true" />Copy</Button>
                      {l.can_delete && (
                        <Button variant="outline" size="icon" className="h-10 w-10" aria-label={`Delete ${l.code}`} onClick={() => setDeleting(l)}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              {rows.length < total && (
                <Button variant="outline" className="h-10" onClick={loadMore} pending={more} disabled={more}>Show more ({total - rows.length} left)</Button>
              )}
            </>
          )}
        </section>
      </div>
      {deleting && (
        <ConfirmDelete title="Delete this short link?" description="The link stops working at once. Posts that already went out with it will lead to a page that says the link does not exist."
          run={() => deleteShortLink(deleting.id)}
          onClose={(done) => { setDeleting(null); if (done) { toast({ title: 'Link deleted' }); load(); } }} />
      )}
    </PageContainer>
  );
}
