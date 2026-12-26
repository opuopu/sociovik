'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { AccountGroups } from '@/components/accounts/account-groups';
import { supabase } from '@/lib/supabase';
import { initiateOAuth, connectWithToken, connectWhatsApp, connectBluesky, networkSetUp, PLATFORM_META, ALL_PLATFORMS } from '@/lib/social';
import { listAccountGroups, type AccountGroup } from '@/lib/account-groups';
import type { WorkspaceAccount } from '@/lib/team-access';
import { canConnectAccounts, oauthErrorText } from '@/lib/account-list';
import { WorkspaceAccounts } from '@/components/accounts/workspace-accounts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { useSearchParams } from 'next/navigation';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { MotionList } from '@/components/ux/motion-list';
import { EmptyState } from '@/components/ux/states';
import { Plus, Loader2, Briefcase } from 'lucide-react';

interface BrandAccount { id: string; brand_id: string | null; platform: string }

interface Brand {
  id: string;
  name: string;
  description: string;
  logo_url: string;
  brand_color: string;
  is_default: boolean;
}

export default function AccountsPage() {
  const { user } = useAuth();
  const workspaceCtx = useWorkspace();
  const { workspace, role, loading: workspaceLoading } = workspaceCtx;
  // `permissions` is added to the workspace context by another change: read it defensively.
  const permissions = (workspaceCtx as unknown as { permissions?: string[] }).permissions ?? [];
  const workspaceId = workspace?.id;
  const showGroups = !!role && role !== 'client';
  const isAdmin = role === 'master_admin' || role === 'admin';
  const canGroup = isAdmin || role === 'manager';
  const canConnect = canConnectAccounts(role, permissions);
  const { toast } = useToast();
  const searchParams = useSearchParams();

  const [groups, setGroups] = useState<AccountGroup[]>([]);
  const [brandAccounts, setBrandAccounts] = useState<BrandAccount[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [connectingPlatform, setConnectingPlatform] = useState<string | null>(null);
  const [reconnectingId, setReconnectingId] = useState<string | null>(null);
  const [showConnectDialog, setShowConnectDialog] = useState(false);
  const [showBrandDialog, setShowBrandDialog] = useState(false);
  const [selectedBrandId, setSelectedBrandId] = useState<string>('');
  const [tokenForm, setTokenForm] = useState({ platform: '', token: '', username: '', displayName: '', channelId: '', accountId: '', businessId: '' });
  const [tokenMode, setTokenMode] = useState(false);
  const [activeTab, setActiveTab] = useState('accounts');
  const [brandForm, setBrandForm] = useState({ name: '', description: '', brand_color: '#2563eb' });
  const [savingBrand, setSavingBrand] = useState(false);
  const [listKey, setListKey] = useState(0);

  const fetchBrands = useCallback(async () => {
    if (!user) return;
    const [brandRes, linkRes] = await Promise.all([
      supabase.from('brands').select('*').eq('user_id', user.id).order('created_at'),
      supabase.from('social_accounts').select('id, brand_id, platform').eq('user_id', user.id).not('brand_id', 'is', null),
    ]);
    const loadErr = brandRes.error ?? linkRes.error;
    if (loadErr) toast({ title: 'Could not load brands', description: loadErr.message, variant: 'destructive' });
    setBrands(brandRes.data ?? []);
    setBrandAccounts((linkRes.data ?? []) as BrandAccount[]);
    const defaultBrand = brandRes.data?.find((b) => b.is_default);
    if (defaultBrand && !selectedBrandId) setSelectedBrandId(defaultBrand.id);
  }, [user]);

  useEffect(() => { fetchBrands(); }, [fetchBrands]);

  const fetchGroups = useCallback(async () => {
    if (!workspaceId || !showGroups) { setGroups([]); return; }
    const res = await listAccountGroups(workspaceId).catch(() => ({ groups: [] as AccountGroup[] }));
    setGroups(res.groups);
  }, [workspaceId, showGroups]);

  useEffect(() => { fetchGroups(); }, [fetchGroups, listKey]);

  const refreshAll = () => { setListKey((k) => k + 1); fetchBrands(); };

  // Handle OAuth callback success/error
  useEffect(() => {
    const connected = searchParams.get('connected');
    const error = searchParams.get('error');
    if (connected) {
      const label = PLATFORM_META[connected]?.label ?? connected;
      if (searchParams.get('shared') === '0') {
        toast({
          title: `${label} connected, but it stayed private`,
          description: 'Only you can use it. Find it in the list and choose Share with team.',
        });
      } else {
        toast({ title: `${label} connected`, variant: 'success' });
      }
      refreshAll();
      window.history.replaceState({}, '', '/dashboard/accounts');
    }
    if (error) {
      // searchParams is already decoded; do not decode again
      const OAUTH_ERRORS: Record<string, string> = {
        missing_params: 'The platform did not return the required details. Please try again.',
        invalid_state: 'The connection link expired or was already used. Please start again.',
        state_lookup_failed: 'Could not verify the connection request. Please try again.',
        state_cleanup_failed: 'Connected, but a cleanup step failed. Refresh the page.',
        unsupported_platform: 'This platform is not supported.',
        token_exchange_failed: 'The platform rejected the sign-in. Check the app settings and try again.',
        long_lived_token_exchange_failed: 'Could not get a long-lived token from Facebook. Please try again.',
        profile_fetch_failed: 'Could not read your profile from the platform.',
        no_facebook_page_found: 'No Facebook Page found. You must be an admin of a Facebook Page.',
        no_instagram_business_account_found: 'No Instagram business account is linked to your Facebook Page.',
        no_tumblr_blog_found: 'No Tumblr blog was found for this login. Create a blog on Tumblr first.',
        save_failed: 'Connected, but saving the account failed. Please try again.',
        connection_failed: 'The connection failed. Please try again.',
      };
      toast({
        title: 'Connection failed',
        description: oauthErrorText(error) ?? OAUTH_ERRORS[error] ?? error.slice(0, 300),
        variant: 'destructive',
      });
      window.history.replaceState({}, '', '/dashboard/accounts');
    }
  }, [searchParams]);

  // Clear the loading state if the user comes back with the browser Back button
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) { setConnectingPlatform(null); setReconnectingId(null); }
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  // New connections are shared with the workspace. A reconnect names the account.
  const handleOAuthConnect = async (platform: string, accountId?: string) => {
    let redirecting = false;
    setConnectingPlatform(platform);
    if (accountId) setReconnectingId(accountId);
    try {
      const result = await initiateOAuth(platform, selectedBrandId || undefined, { workspaceId, accountId });
      if (result.error) {
        toast({ title: 'Connection error', description: result.error, variant: 'destructive' });
        return;
      }
      if (result.mode === 'token') {
        setTokenForm({ platform, token: '', username: '', displayName: '', channelId: '', accountId: accountId ?? '', businessId: '' });
        setTokenMode(true);
        setShowConnectDialog(true);
        return;
      }
      if (result.authUrl) {
        // Keep the loading state until the browser leaves for the platform's login page
        redirecting = true;
        window.location.href = result.authUrl;
      }
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      if (!redirecting) { setConnectingPlatform(null); setReconnectingId(null); }
    }
  };

  const handlePlatformClick = (platform: string) => {
    if (connectingPlatform) return;
    if (!networkSetUp(platform)) {
      toast({ title: `${PLATFORM_META[platform]?.label ?? platform} is not connected yet`, description: 'Ask your admin to add the key.', variant: 'destructive' });
      return;
    }
    handleOAuthConnect(platform);
  };

  const isWhatsApp = tokenForm.platform === 'whatsapp';
  const isBluesky = tokenForm.platform === 'bluesky';
  // WhatsApp: the two ids are needed, the token is optional (the server tries the user's Facebook login).
  const tokenFormReady = isWhatsApp ? !!tokenForm.channelId.trim() && !!tokenForm.businessId.trim()
    : isBluesky ? !!tokenForm.username.trim() && !!tokenForm.token.trim() : !!tokenForm.token;

  const handleTokenConnect = async () => {
    if (!tokenFormReady || !tokenForm.platform) return;
    setConnectingPlatform(tokenForm.platform);
    try {
      const result = isBluesky ? await connectBluesky(
        tokenForm.username.trim(), tokenForm.token.trim(), tokenForm.channelId.trim(),
        selectedBrandId || undefined, { workspaceId, accountId: tokenForm.accountId || undefined },
      ) : isWhatsApp ? await connectWhatsApp(
        tokenForm.channelId.trim(), tokenForm.businessId.trim(), tokenForm.token.trim(),
        selectedBrandId || undefined, { workspaceId, accountId: tokenForm.accountId || undefined },
      ) : await connectWithToken(
        tokenForm.platform, tokenForm.token,
        tokenForm.username || tokenForm.platform,
        tokenForm.displayName || tokenForm.platform,
        selectedBrandId || undefined,
        tokenForm.channelId || undefined,
        { workspaceId, accountId: tokenForm.accountId || undefined },
      );
      if (result.error) throw new Error(oauthErrorText(result.code ?? '') ?? result.error);
      const label = PLATFORM_META[tokenForm.platform]?.label;
      const warning = (result as { warning?: string | null }).warning;
      if (warning) {
        toast({ title: `${label} connected`, description: warning, variant: 'destructive' });
      } else if (result.shared === false || result.shared === 0) {
        toast({ title: `${label} connected, but it stayed private`, description: 'Only you can use it. Find it in the list and choose Share with team.' });
      } else {
        toast({ title: `${label} connected`, variant: 'success' });
      }
      setShowConnectDialog(false);
      setTokenMode(false);
      refreshAll();
    } catch (err: any) {
      toast({ title: 'Connection failed', description: err.message, variant: 'destructive' });
    } finally {
      setConnectingPlatform(null);
      setReconnectingId(null);
    }
  };

  const handleSaveBrand = async () => {
    if (!user || !brandForm.name.trim()) return;
    setSavingBrand(true);
    try {
      const { error } = await supabase.from('brands').insert({
        user_id: user.id,
        name: brandForm.name,
        description: brandForm.description,
        brand_color: brandForm.brand_color,
        is_default: brands.length === 0,
      });
      if (error) throw error;
      toast({ title: 'Brand created', variant: 'success' });
      setBrandForm({ name: '', description: '', brand_color: '#2563eb' });
      setShowBrandDialog(false);
      fetchBrands();
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setSavingBrand(false);
    }
  };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Social accounts"
        description="Connect, share and manage the social accounts your team posts with"
        actions={
          <>
            <Button variant="outline" onClick={() => setShowBrandDialog(true)}>
              <Briefcase className="mr-1.5 h-4 w-4" />New brand
            </Button>
            {canConnect && (
              <Button onClick={() => { setTokenMode(false); setShowConnectDialog(true); }}>
                <Plus className="mr-1.5 h-4 w-4" />Connect account
              </Button>
            )}
          </>
        }
      />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="accounts">Accounts</TabsTrigger>
          {canConnect && <TabsTrigger value="platforms">Add platform</TabsTrigger>}
          <TabsTrigger value="brands">Brands</TabsTrigger>
          {showGroups && <TabsTrigger value="groups">Groups</TabsTrigger>}
        </TabsList>

        {/* CONNECTED ACCOUNTS */}
        <TabsContent value="accounts">
          {workspaceId ? (
            <WorkspaceAccounts
              key={workspaceId}
              workspaceId={workspaceId}
              isAdmin={isAdmin}
              canGroup={canGroup}
              canConnect={canConnect}
              groups={groups}
              reconnecting={reconnectingId}
              onReconnect={(a: WorkspaceAccount) => handleOAuthConnect(a.platform, a.id)}
              onConnect={() => setActiveTab('platforms')}
              onChanged={refreshAll}
            />
          ) : workspaceLoading ? null : (
            <EmptyState icon={Briefcase} title="No workspace selected" description="Choose a workspace to see its accounts." />
          )}
        </TabsContent>

        {/* ADD PLATFORM */}
        <TabsContent value="platforms">
          <p className="mb-4 text-sm text-muted-foreground">
            Accounts you connect here are shared with your team. Admins and the people you assign can post with them, and they never see the password or access key.
          </p>
          <div className="mb-6">
            <Label className="text-sm font-medium text-foreground mb-2 block">Connect to brand</Label>
            <div className="flex flex-wrap gap-2">
              {brands.map((b) => (
                <button
                  key={b.id}
                  onClick={() => setSelectedBrandId(b.id)}
                  aria-pressed={selectedBrandId === b.id}
                  className={`flex min-h-10 items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium border transition-colors ${selectedBrandId === b.id ? 'border-primary bg-accent text-accent-foreground' : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground'}`}
                >
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: b.brand_color }} />
                  {b.name}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
            {ALL_PLATFORMS.map((platform) => {
              const meta = PLATFORM_META[platform];
              const isConnecting = connectingPlatform === platform;
              return (
                <button
                  key={platform}
                  onClick={() => handlePlatformClick(platform)}
                  disabled={!!connectingPlatform}
                  className="relative flex flex-col items-center gap-2.5 p-4 min-h-[8rem] rounded-xl border border-border/70 bg-card lift transition-colors text-center disabled:opacity-70"
                >
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center text-xl font-bold text-white"
                    style={{ backgroundColor: meta.color === '#000000' ? '#1a1a1a' : meta.color }}>
                    {meta.icon}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-foreground">{meta.label}</p>
                    <p className="text-xs mt-0.5 text-muted-foreground">{!networkSetUp(platform) ? 'Not set up yet' : meta.tokenBased ? 'Token auth' : 'OAuth'}</p>
                  </div>
                  {isConnecting && (
                    <div className="absolute inset-0 bg-card/80 rounded-xl flex items-center justify-center">
                      <Loader2 className="w-5 h-5 animate-spin text-primary" />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </TabsContent>

        {/* BRANDS */}
        <TabsContent value="brands">
          {brands.length === 0 ? (
            <EmptyState
              icon={Briefcase}
              title="No brands yet"
              description="Brands group the accounts you manage together."
              actionLabel="Create your first brand"
              onAction={() => setShowBrandDialog(true)}
            />
          ) : (
            <MotionList className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {brands.map((brand) => {
                const linked = brandAccounts.filter((a) => a.brand_id === brand.id);
                return (
                  <div key={brand.id} className="rounded-xl border border-border/70 bg-card p-4 shadow-card sm:p-5">
                    <div>
                      <div className="flex items-center gap-3 mb-3">
                        <div className="w-10 h-10 shrink-0 rounded-xl flex items-center justify-center text-white font-bold text-lg"
                          style={{ backgroundColor: brand.brand_color }}>
                          {brand.name[0]}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="min-w-0 break-words text-base font-semibold text-foreground">{brand.name}</p>
                            {brand.is_default && <Badge variant="info">Default</Badge>}
                          </div>
                          {brand.description && <p className="text-sm text-muted-foreground">{brand.description}</p>}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {linked.length === 0 ? (
                          <p className="text-sm text-muted-foreground">No accounts linked</p>
                        ) : linked.map((a) => (
                          <span key={a.id} className="text-xs bg-muted text-muted-foreground px-2.5 py-1 rounded-full capitalize">{a.platform}</span>
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground mt-2">{linked.length} of your accounts</p>
                    </div>
                  </div>
                );
              })}
            </MotionList>
          )}
        </TabsContent>

        {/* GROUPS */}
        {showGroups && (
          <TabsContent value="groups">
            <AccountGroups />
          </TabsContent>
        )}
      </Tabs>

      {/* Connect Dialog */}
      <Dialog open={showConnectDialog} onOpenChange={(o) => { setShowConnectDialog(o); if (!o) setTokenMode(false); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tokenMode ? `${tokenForm.accountId ? 'Reconnect' : 'Connect'} ${PLATFORM_META[tokenForm.platform]?.label}` : 'Connect a platform'}</DialogTitle>
          </DialogHeader>
          {tokenMode ? (
            <div className="space-y-4 pt-2">
              {isWhatsApp && (
                <>
                  <p className="text-sm text-muted-foreground">
                    WhatsApp is used in the Social Inbox: customer messages come in there and your team replies. Find both IDs in WhatsApp Manager or under WhatsApp, API Setup in the Meta app dashboard.
                  </p>
                  <div>
                    <Label htmlFor="wa-phone-id" className="text-sm font-medium text-foreground mb-1.5 block">Phone number ID</Label>
                    <Input id="wa-phone-id" inputMode="numeric" placeholder="e.g. 106540352242922" value={tokenForm.channelId}
                      onChange={(e) => setTokenForm({ ...tokenForm, channelId: e.target.value })} className="h-10" />
                  </div>
                  <div>
                    <Label htmlFor="wa-business-id" className="text-sm font-medium text-foreground mb-1.5 block">WhatsApp Business account ID</Label>
                    <Input id="wa-business-id" inputMode="numeric" placeholder="e.g. 102290129340398" value={tokenForm.businessId}
                      onChange={(e) => setTokenForm({ ...tokenForm, businessId: e.target.value })} className="h-10" />
                  </div>
                </>
              )}
              {isBluesky && (
                <>
                  <p className="text-sm text-muted-foreground">
                    Use an app password, not your main Bluesky password. In Bluesky, open Settings, Privacy and security, App passwords, and choose Add App Password. You can remove it there at any time.
                  </p>
                  <div>
                    <Label htmlFor="bsky-handle" className="text-sm font-medium text-foreground mb-1.5 block">Handle</Label>
                    <Input id="bsky-handle" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="name.bsky.social" value={tokenForm.username}
                      onChange={(e) => setTokenForm({ ...tokenForm, username: e.target.value })} className="h-10" />
                  </div>
                </>
              )}
              <div>
                <Label htmlFor="token-input" className="text-sm font-medium text-foreground mb-1.5 block">
                  {tokenForm.platform === 'telegram' ? 'Bot Token' : isWhatsApp ? 'Access token (optional)' : isBluesky ? 'App password' : 'Access Token'}
                </Label>
                <Input
                  id="token-input"
                  type="password"
                  autoComplete="new-password"
                  placeholder={tokenForm.platform === 'telegram' ? '123456:ABC-DEF...' : isBluesky ? 'xxxx-xxxx-xxxx-xxxx' : 'Enter token...'}
                  value={tokenForm.token}
                  onChange={(e) => setTokenForm({ ...tokenForm, token: e.target.value })}
                  className="h-10"
                />
                {isWhatsApp && (
                  <p className="text-xs text-muted-foreground mt-1">A system user token with the whatsapp_business_management and whatsapp_business_messaging permissions. Leave empty to use your Facebook login. It is stored encrypted.</p>
                )}
                {isBluesky && (
                  <p className="text-xs text-muted-foreground mt-1">We use it once to sign in and do not store it. Only the sign-in session is kept, encrypted.</p>
                )}
                {tokenForm.platform === 'telegram' && (
                  <p className="text-xs text-muted-foreground mt-1">Create a bot via <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer" className="text-primary underline">@BotFather</a> to get your token.</p>
                )}
              </div>
              {isBluesky && (
                <div>
                  <Label htmlFor="bsky-pds" className="text-sm font-medium text-foreground mb-1.5 block">Server (optional)</Label>
                  <Input id="bsky-pds" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="https://bsky.social" value={tokenForm.channelId}
                    onChange={(e) => setTokenForm({ ...tokenForm, channelId: e.target.value })} className="h-10" />
                  <p className="text-xs text-muted-foreground mt-1">Leave empty unless your account is on your own server. Only https:// addresses work.</p>
                </div>
              )}
              {tokenForm.platform === 'telegram' && (
                <div>
                  <Label className="text-sm font-medium text-foreground mb-1.5 block">Channel / Chat ID (optional)</Label>
                  <Input
                    placeholder="e.g. @mychannel or -100123456"
                    value={tokenForm.channelId}
                    onChange={(e) => setTokenForm({ ...tokenForm, channelId: e.target.value })}
                    className="h-10"
                  />
                </div>
              )}
              <Button
                onClick={handleTokenConnect}
                disabled={!tokenFormReady || !!connectingPlatform}
                pending={!!connectingPlatform}
                className="w-full"
              >
                Connect
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2">
              {ALL_PLATFORMS.map((platform) => {
                const meta = PLATFORM_META[platform];
                const isConnecting = connectingPlatform === platform;
                return (
                  <button
                    key={platform}
                    onClick={() => handlePlatformClick(platform)}
                    disabled={!!connectingPlatform}
                    className={`relative flex flex-col items-center gap-2 p-3 rounded-xl border border-border/70 transition-colors hover:border-primary/40 hover:bg-accent ${connectingPlatform && !isConnecting ? 'opacity-50' : ''}`}
                  >
                    <div className="w-9 h-9 rounded-lg flex items-center justify-center text-lg font-bold text-white"
                      style={{ backgroundColor: meta.color === '#000000' ? '#1a1a1a' : meta.color }}>
                      {isConnecting ? <Loader2 className="w-4 h-4 animate-spin" /> : meta.icon}
                    </div>
                    <span className="text-xs text-foreground font-medium leading-tight text-center">{meta.label}</span>
                    {isConnecting && <span className="text-xs font-medium text-primary">Opening</span>}
                  </button>
                );
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Brand Dialog */}
      <Dialog open={showBrandDialog} onOpenChange={setShowBrandDialog}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Create a brand</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div>
              <Label className="text-sm font-medium text-foreground mb-1.5 block">Brand name</Label>
              <Input placeholder="e.g. My Startup" value={brandForm.name} onChange={(e) => setBrandForm({ ...brandForm, name: e.target.value })} className="h-10" />
            </div>
            <div>
              <Label className="text-sm font-medium text-foreground mb-1.5 block">Description (optional)</Label>
              <Input placeholder="What is this brand about?" value={brandForm.description} onChange={(e) => setBrandForm({ ...brandForm, description: e.target.value })} className="h-10" />
            </div>
            <div>
              <Label className="text-sm font-medium text-foreground mb-1.5 block">Brand color</Label>
              <div className="flex items-center gap-2">
                <input type="color" value={brandForm.brand_color} onChange={(e) => setBrandForm({ ...brandForm, brand_color: e.target.value })} className="w-10 h-10 rounded border border-input cursor-pointer p-0.5" />
                <Input value={brandForm.brand_color} onChange={(e) => setBrandForm({ ...brandForm, brand_color: e.target.value })} className="h-9 font-mono text-sm" />
              </div>
            </div>
            <Button onClick={handleSaveBrand} disabled={!brandForm.name.trim()} pending={savingBrand} className="w-full">
              Create brand
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
