'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/hooks/use-toast';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Save, Building, Users, AlertTriangle, Palette, Trash2, CreditCard, Check, ChevronRight, Globe,
} from 'lucide-react';
import { WhiteLabelSettings } from '@/components/workspace/white-label-settings';
import { WorkspaceSecurityCard } from '@/components/workspace/workspace-security-card';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { Spinner } from '@/components/ux/spinner';
import { SlidingIndicator } from '@/components/ux/sliding-indicator';
import { startRouteProgress } from '@/components/ux/route-progress';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { BUSINESS_TYPES, COMPANY_SIZES, normalizeWebsite } from '@/lib/org-users-rules';
import { uploadMedia } from '@/lib/media-upload';
import { ImagePlus, X } from 'lucide-react';

const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const LOGO_MAX_BYTES = 2 * 1024 * 1024;

const TIMEZONES = [
  'UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
  'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Asia/Kolkata', 'Asia/Singapore',
  'Asia/Tokyo', 'Australia/Sydney',
];

const INDUSTRIES = [
  'Technology', 'Marketing & Advertising', 'Healthcare', 'Finance', 'E-commerce',
  'Education', 'Real Estate', 'Hospitality', 'Media & Entertainment', 'Fashion',
  'Food & Beverage', 'Non-profit', 'Other',
];

const COUNTRIES = [
  'India', 'United States', 'United Kingdom', 'Canada', 'Australia',
  'Germany', 'France', 'Singapore', 'UAE', 'Other',
];

const BRAND_COLORS = [
  '#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6',
  '#06B6D4', '#EC4899', '#6366F1', '#14B8A6', '#F97316',
];

type Tab = 'profile' | 'branding' | 'whitelabel' | 'billing' | 'danger';

const LABEL = 'mb-1.5 block text-sm font-medium text-foreground';

export default function WorkspaceSettingsPage() {
  const { user } = useAuth();
  const { workspace, role, refreshWorkspace, canDo } = useWorkspace();
  const { toast } = useToast();
  const router = useRouter();

  const [tab, setTab] = useState<Tab>('profile');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const isOwner = workspace?.owner_id === user?.id || role === 'admin' || role === 'master_admin';

  // Profile form
  const [profile, setProfile] = useState({
    name: '', website: '', industry: '', timezone: 'UTC', country: '', description: '',
    business_type: '', company_size: '', logo_url: '',
  });
  const [websiteError, setWebsiteError] = useState<string | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);

  // Branding form
  const [branding, setBranding] = useState({ logo_url: '', brand_color: '#3B82F6' });

  // Danger zone
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [leaveConfirm, setLeaveConfirm] = useState('');
  const [dangerBusy, setDangerBusy] = useState(false);

  useEffect(() => { setDeleteConfirm(''); setLeaveConfirm(''); }, [workspace?.id]);

  useEffect(() => {
    if (!workspace) return;
    setProfile({
      name: workspace.name,
      website: workspace.website ?? '',
      industry: workspace.industry ?? '',
      timezone: workspace.timezone ?? 'UTC',
      country: (workspace as any).country ?? '',
      description: (workspace as any).description ?? '',
      business_type: (workspace as any).business_type ?? '',
      company_size: (workspace as any).company_size ?? '',
      logo_url: workspace.logo_url ?? '',
    });
    setWebsiteError(null);
    setBranding({
      logo_url: workspace.logo_url ?? '',
      brand_color: (workspace as any).brand_color ?? '#3B82F6',
    });
  }, [workspace]);

  const handleSaveProfile = async () => {
    if (!workspace || !profile.name.trim()) return;
    const site = normalizeWebsite(profile.website);
    setWebsiteError(site.error);
    if (site.error) return;
    setSaving(true);
    const { error } = await supabase.from('workspaces').update({
      name: profile.name.trim(),
      website: site.value,
      logo_url: profile.logo_url || null,
      business_type: profile.business_type || null,
      company_size: profile.company_size || null,
      industry: profile.industry || null,
      timezone: profile.timezone,
      country: profile.country || null,
      description: profile.description || null,
      updated_at: new Date().toISOString(),
    }).eq('id', workspace.id);
    setSaving(false);
    if (!error) {
      setSaved(true);
      await refreshWorkspace();
      setTimeout(() => setSaved(false), 2500);
    } else {
      showError('Could not save changes', error.message);
    }
  };

  const handleSaveBranding = async () => {
    if (!workspace) return;
    setSaving(true);
    const { error } = await supabase.from('workspaces').update({
      logo_url: branding.logo_url || null,
      brand_color: branding.brand_color,
      updated_at: new Date().toISOString(),
    }).eq('id', workspace.id);
    setSaving(false);
    if (!error) {
      setSaved(true);
      await refreshWorkspace();
      setTimeout(() => setSaved(false), 2500);
    } else {
      showError('Could not save changes', error.message);
    }
  };

  const showError = (title: string, description: string) =>
    toast({ title, description, variant: 'destructive' });

  const handleLogo = async (file: File | undefined) => {
    if (!file || !workspace || !user) return;
    if (!LOGO_TYPES.includes(file.type)) { showError('Logo not added', 'Choose a PNG, JPG or WebP image.'); return; }
    if (file.size > LOGO_MAX_BYTES) { showError('Logo not added', 'The image must be 2 MB or smaller.'); return; }
    setLogoBusy(true);
    const result = await uploadMedia([file], user.id, workspace.id);
    setLogoBusy(false);
    const url = result.uploaded[0]?.file_url;
    if (!url) { showError('Logo upload failed', result.errors[0] ?? 'Try again.'); return; }
    setProfile((p) => ({ ...p, logo_url: url }));
    toast({ title: 'Logo ready', description: 'Press Save changes to keep it.' });
  };

  const isConfirmed = (typed: string) => typed.trim() !== '' && typed.trim() === workspace?.name.trim();

  const handleLeave = async () => {
    if (!workspace || !user || workspace.owner_id === user.id || !isConfirmed(leaveConfirm)) return;
    setDangerBusy(true);
    const { data, error } = await supabase.from('workspace_members').delete()
      .eq('workspace_id', workspace.id).eq('user_id', user.id).select('id');
    if (error || !data?.length) {
      setDangerBusy(false);
      showError('Could not leave the workspace', error?.message ?? 'You are not a member of this workspace.');
      return;
    }
    toast({ title: `You left ${workspace.name}`, variant: 'success' });
    await refreshWorkspace();
    setDangerBusy(false);
    startRouteProgress();
    router.push('/dashboard');
  };

  const handleDelete = async () => {
    if (!workspace || !user || workspace.owner_id !== user.id || !isConfirmed(deleteConfirm)) return;
    setDangerBusy(true);
    const { data, error } = await supabase.from('workspaces').delete().eq('id', workspace.id).select('id');
    if (error || !data?.length) {
      setDangerBusy(false);
      showError('Could not delete the workspace', error?.message ?? 'You do not have permission to delete this workspace.');
      return;
    }
    toast({ title: `${workspace.name} was deleted`, variant: 'success' });
    await refreshWorkspace();
    setDangerBusy(false);
    startRouteProgress();
    router.push('/dashboard');
  };

  if (!workspace) {
    return (
      <div className="flex justify-center p-12">
        <Spinner label="Loading workspace" />
      </div>
    );
  }

  const tabs: { id: Tab; label: string; icon: React.ElementType }[] = [
    { id: 'profile',  label: 'Organization',      icon: Building },
    { id: 'branding', label: 'Branding',           icon: Palette },
    ...(isOwner ? [{ id: 'whitelabel' as Tab, label: 'White label', icon: Globe }] : []),
    { id: 'billing',  label: 'Billing',            icon: CreditCard },
    { id: 'danger',   label: 'Danger zone',        icon: AlertTriangle },
  ];

  const SaveBtn = ({ onClick }: { onClick: () => void }) =>
    isOwner ? (
      <Button className="w-full sm:w-auto sm:min-w-[10rem]" pending={saving} onClick={onClick} disabled={saving}>
        {saved ? <><Check className="mr-2 h-4 w-4 animate-pop" />Saved</>
          : <><Save className="mr-2 h-4 w-4" />Save changes</>
        }
      </Button>
    ) : null;

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Workspace settings"
        description={<>{workspace.name} — manage your workspace configuration.</>}
        actions={canDo('manage_members') && (
          <Button asChild variant="outline">
            <Link href="/dashboard/team"><Users className="mr-2 h-4 w-4" aria-hidden="true" /> Manage members</Link>
          </Button>
        )}
      />

      <div className="flex flex-col gap-6 lg:flex-row">
        {/* Section nav: a scrolling row on small screens, a side column on large ones */}
        <aside className="min-w-0 lg:w-56 lg:flex-shrink-0">
          <nav aria-label="Workspace settings" className="group/slide relative isolate -mx-4 flex gap-1 overflow-x-auto px-4 py-1 scrollbar-none sm:-mx-6 sm:px-6 lg:mx-0 lg:flex-col lg:overflow-visible lg:p-0">
            {tabs.map((t) => {
              const active = tab === t.id;
              const isDanger = t.id === 'danger';
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  aria-current={active ? 'true' : undefined}
                  className={`flex h-11 flex-shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-3.5 text-left text-sm font-semibold transition-colors lg:w-full ${
                    active
                      ? `group-data-[slide=ready]/slide:bg-transparent ${isDanger ? 'bg-destructive-soft text-destructive' : 'bg-accent text-accent-foreground'}`
                      : isDanger ? 'text-destructive hover:bg-destructive-soft' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                  }`}
                >
                  <t.icon className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                  {t.label}
                </button>
              );
            })}
            <SlidingIndicator selector='[aria-current="true"]' className={`rounded-lg ${tab === 'danger' ? 'bg-destructive-soft' : 'bg-accent'}`} />
          </nav>
        </aside>

        {/* Tab content */}
        <div key={tab} className="min-w-0 flex-1 animate-fade-in">

          {/* ── Profile ─────────────────────────────────────────── */}
          {tab === 'profile' && (
            <div className="space-y-8">
              <Card>
                <CardHeader className="pb-4">
                  <CardTitle>Organization profile</CardTitle>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="flex flex-wrap items-center gap-4">
                    <Avatar className="h-16 w-16 rounded-xl">
                      <AvatarImage src={profile.logo_url || undefined} alt="" className="object-cover" />
                      <AvatarFallback className="rounded-xl bg-accent text-lg font-semibold text-accent-foreground">
                        {(profile.name.trim()[0] ?? '?').toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <p className="mb-1.5 text-sm font-medium text-foreground">Logo</p>
                      {isOwner ? (
                        <div className="flex flex-wrap gap-2">
                          <Button variant="outline" size="sm" asChild disabled={logoBusy}>
                            <label className="cursor-pointer focus-within:ring-2 focus-within:ring-ring">
                              <ImagePlus className="mr-1.5 h-4 w-4" aria-hidden="true" />{logoBusy ? 'Uploading...' : profile.logo_url ? 'Change logo' : 'Upload logo'}
                              <input type="file" accept={LOGO_TYPES.join(',')} className="sr-only" disabled={logoBusy}
                                onChange={(e) => { handleLogo(e.target.files?.[0]); e.target.value = ''; }} />
                            </label>
                          </Button>
                          {profile.logo_url && (
                            <Button variant="ghost" size="sm" onClick={() => setProfile({ ...profile, logo_url: '' })} disabled={logoBusy}>
                              <X className="mr-1.5 h-4 w-4" aria-hidden="true" />Remove
                            </Button>
                          )}
                        </div>
                      ) : null}
                      <p className="mt-1 text-xs text-muted-foreground">PNG, JPG or WebP, up to 2 MB.</p>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="ws-name" className={LABEL}>Workspace Name *</label>
                    <Input id="ws-name" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                      placeholder="My Agency" disabled={!isOwner} />
                  </div>
                  <div>
                    <label htmlFor="ws-description" className={LABEL}>Description</label>
                    <Textarea id="ws-description" value={profile.description} onChange={(e) => setProfile({ ...profile, description: e.target.value })}
                      placeholder="Brief description of your workspace..." className="resize-none" rows={2} disabled={!isOwner} />
                  </div>
                  <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                    <div>
                      <label htmlFor="ws-website" className={LABEL}>Website</label>
                      <Input id="ws-website" value={profile.website} onChange={(e) => { setProfile({ ...profile, website: e.target.value }); setWebsiteError(null); }}
                        onBlur={() => setWebsiteError(normalizeWebsite(profile.website).error)}
                        placeholder="https://myagency.com" disabled={!isOwner} inputMode="url"
                        aria-invalid={!!websiteError} aria-describedby={websiteError ? 'ws-website-error' : undefined} />
                      {websiteError && <p id="ws-website-error" role="alert" className="mt-1 text-xs text-destructive">{websiteError}</p>}
                    </div>
                    <div>
                      <label htmlFor="ws-business-type" className={LABEL}>Business type</label>
                      <Select value={profile.business_type} onValueChange={(v) => setProfile({ ...profile, business_type: v })} disabled={!isOwner}>
                        <SelectTrigger id="ws-business-type"><SelectValue placeholder="Select..." /></SelectTrigger>
                        <SelectContent>{BUSINESS_TYPES.map((b) => <SelectItem key={b.value} value={b.value}>{b.label}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div>
                      <label htmlFor="ws-company-size" className={LABEL}>Company size</label>
                      <Select value={profile.company_size} onValueChange={(v) => setProfile({ ...profile, company_size: v })} disabled={!isOwner}>
                        <SelectTrigger id="ws-company-size"><SelectValue placeholder="Select..." /></SelectTrigger>
                        <SelectContent>{COMPANY_SIZES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div>
                      <label htmlFor="ws-industry" className={LABEL}>Industry</label>
                      <Select value={profile.industry} onValueChange={(v) => setProfile({ ...profile, industry: v })} disabled={!isOwner}>
                        <SelectTrigger id="ws-industry"><SelectValue placeholder="Select..." /></SelectTrigger>
                        <SelectContent>{INDUSTRIES.map((i) => <SelectItem key={i} value={i}>{i}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div>
                      <label htmlFor="ws-country" className={LABEL}>Country</label>
                      <Select value={profile.country} onValueChange={(v) => setProfile({ ...profile, country: v })} disabled={!isOwner}>
                        <SelectTrigger id="ws-country"><SelectValue placeholder="Select..." /></SelectTrigger>
                        <SelectContent>{COUNTRIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div>
                      <label htmlFor="ws-timezone" className={LABEL}>Timezone</label>
                      <Select value={profile.timezone} onValueChange={(v) => setProfile({ ...profile, timezone: v })} disabled={!isOwner}>
                        <SelectTrigger id="ws-timezone"><SelectValue /></SelectTrigger>
                        <SelectContent>{TIMEZONES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="flex justify-end border-t border-border/70 pt-5 empty:hidden"><SaveBtn onClick={handleSaveProfile} /></div>
                </CardContent>
              </Card>

              <WorkspaceSecurityCard />

              {/* Read-only details */}
              <section className="px-1">
                  <h2 className="mb-1 text-lg font-semibold text-foreground">Workspace details</h2>
                  <dl className="divide-y divide-border/70">
                    {[
                      { label: 'Workspace ID', value: workspace.id, mono: true },
                      { label: 'Plan', value: workspace.plan ?? 'free' },
                      { label: 'Owner', value: workspace.owner_id === user?.id ? 'You' : workspace.owner_id },
                      { label: 'Created', value: new Date(workspace.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) },
                    ].map((item) => (
                      <div key={item.label} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                        <dt className="text-sm text-muted-foreground">{item.label}</dt>
                        <dd className={`min-w-0 break-all text-foreground ${item.mono ? 'font-mono text-xs' : 'text-sm font-medium'}`}>{item.value}</dd>
                      </div>
                    ))}
                  </dl>
              </section>
            </div>
          )}

          {/* ── Branding ────────────────────────────────────────── */}
          {tab === 'branding' && (
            <Card>
              <CardHeader className="pb-4">
                <CardTitle>Branding</CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Live preview */}
                <div className="flex items-center gap-4">
                  <div
                    className="flex h-14 w-14 flex-shrink-0 items-center justify-center overflow-hidden rounded-xl text-lg font-bold text-white"
                    style={{ backgroundColor: branding.brand_color }}
                  >
                    {branding.logo_url
                      ? <img src={branding.logo_url} alt="" className="h-full w-full rounded-xl object-cover" />
                      : workspace.name.slice(0, 2).toUpperCase()
                    }
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-foreground">{workspace.name}</p>
                    <p className="text-sm text-muted-foreground">{profile.industry || 'No industry'}</p>
                  </div>
                </div>

                <div>
                  <label htmlFor="ws-logo" className={LABEL}>Logo URL</label>
                  <Input id="ws-logo" value={branding.logo_url} onChange={(e) => setBranding({ ...branding, logo_url: e.target.value })}
                    placeholder="https://yourcompany.com/logo.png" disabled={!isOwner} />
                  <p className="mt-1.5 text-xs text-muted-foreground">Paste a direct URL to your logo image (PNG, SVG recommended).</p>
                </div>

                <div>
                  <p className={LABEL}>Brand color</p>
                  <div className="flex flex-wrap items-center gap-3">
                    {BRAND_COLORS.map((c) => (
                      <button key={c} type="button" aria-label={`Use color ${c}`} aria-pressed={branding.brand_color === c}
                        onClick={() => isOwner && setBranding({ ...branding, brand_color: c })}
                        className={`h-10 w-10 rounded-lg ${branding.brand_color === c ? 'ring-2 ring-foreground ring-offset-2' : ''} ${!isOwner ? 'cursor-not-allowed opacity-50' : ''}`}
                        style={{ backgroundColor: c }} disabled={!isOwner} />
                    ))}
                    <label className="flex items-center gap-2 text-sm text-muted-foreground">
                      <input type="color" value={branding.brand_color} disabled={!isOwner}
                        onChange={(e) => setBranding({ ...branding, brand_color: e.target.value })}
                        className="h-10 w-10 cursor-pointer rounded-lg border border-input bg-background p-1 disabled:cursor-not-allowed disabled:opacity-50" />
                      Custom
                    </label>
                  </div>
                </div>
                <div className="flex justify-end border-t border-border/70 pt-5 empty:hidden"><SaveBtn onClick={handleSaveBranding} /></div>
              </CardContent>
            </Card>
          )}

          {/* ── White label (owner and admins) ──────────────────── */}
          {tab === 'whitelabel' && isOwner && (
            <WhiteLabelSettings workspaceId={workspace.id} workspaceName={workspace.name} canEdit={isOwner} />
          )}

          {/* ── Billing ─────────────────────────────────────────── */}
          {tab === 'billing' && (
            <Card>
              <CardHeader className="pb-4">
                <CardTitle>Billing & plan</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-2xl font-bold capitalize text-foreground">{workspace.plan ?? 'free'} Plan</p>
                    <p className="mt-0.5 text-sm text-muted-foreground">Active workspace subscription</p>
                  </div>
                  <Button asChild>
                    <a href="/billing">Manage Billing <ChevronRight className="ml-1 h-4 w-4" /></a>
                  </Button>
                </div>
                <p className="max-w-[70ch] border-t border-border/70 pt-4 text-sm leading-relaxed text-muted-foreground">
                  Billing is managed at the account level. Visit the Billing page to upgrade your plan, view invoices, or manage your subscription.
                </p>
              </CardContent>
            </Card>
          )}

          {/* ── Danger Zone ─────────────────────────────────────── */}
          {tab === 'danger' && (
            <Card className="border-destructive/30">
              <CardHeader className="pb-4">
                <CardTitle className="flex items-center gap-2 text-destructive">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" /> Danger Zone
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-8">
                <div>
                  <p className="font-semibold text-foreground">Leave workspace</p>
                  {workspace.owner_id === user?.id ? (
                    <p className="mt-1 text-sm text-muted-foreground">You own this workspace, so you cannot leave it. You can delete it below.</p>
                  ) : (
                    <>
                      <p className="mb-4 mt-1 text-sm leading-relaxed text-muted-foreground">
                        Remove yourself from this workspace. You will lose access to all workspace data.
                        Type <strong className="text-foreground">{workspace.name}</strong> to confirm.
                      </p>
                      <div className="flex flex-col gap-3 sm:flex-row">
                        <Input
                          value={leaveConfirm}
                          onChange={(e) => setLeaveConfirm(e.target.value)}
                          placeholder={workspace.name}
                          aria-label="Type the workspace name to leave"
                          className="sm:max-w-sm"
                        />
                        <Button
                          variant="outline"
                          className="border-destructive/40 text-destructive hover:border-destructive hover:bg-destructive-soft hover:text-destructive"
                          pending={dangerBusy}
                          onClick={handleLeave}
                          disabled={!isConfirmed(leaveConfirm) || dangerBusy}
                        >
                          Leave
                        </Button>
                      </div>
                    </>
                  )}
                </div>

                {workspace.owner_id === user?.id && (
                  <div className="border-t border-border/70 pt-6">
                    <p className="font-semibold text-destructive">Delete workspace</p>
                    <p className="mb-4 mt-1 max-w-[70ch] text-sm leading-relaxed text-foreground">
                      Permanently delete this workspace with its members, clients, projects and reports. This action cannot be undone.
                      Type <strong>{workspace.name}</strong> to confirm.
                    </p>
                    <div className="flex flex-col gap-3 sm:flex-row">
                      <Input
                        value={deleteConfirm}
                        onChange={(e) => setDeleteConfirm(e.target.value)}
                        placeholder={workspace.name}
                        aria-label="Type the workspace name to delete it"
                        className="sm:max-w-sm"
                      />
                      <Button
                        variant="destructive"
                        pending={dangerBusy}
                        onClick={handleDelete}
                        disabled={!isConfirmed(deleteConfirm) || dangerBusy}
                      >
                        <Trash2 className="mr-2 h-4 w-4" /> Delete Workspace
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </PageContainer>
  );
}
