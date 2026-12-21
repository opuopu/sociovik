'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { AccountGroups } from '@/components/accounts/account-groups';
import { supabase } from '@/lib/supabase';
import { initiateOAuth, connectWithToken, disconnectAccount, PLATFORM_META, ALL_PLATFORMS } from '@/lib/social';
import { PinterestBoardPicker } from '@/components/accounts/pinterest-board-picker';
import { PlatformIcon } from '@/components/marketing/platforms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { useSearchParams } from 'next/navigation';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { StatCard } from '@/components/ux/stat-card';
import { StatGrid } from '@/components/ux/stat-grid';
import { MotionList } from '@/components/ux/motion-list';
import { Spinner } from '@/components/ux/spinner';
import { EmptyState } from '@/components/ux/states';
import {
  Plus, Loader2, CheckCircle, XCircle, AlertCircle, ExternalLink, RefreshCw, Trash2, Globe,
  Users, Briefcase,
} from 'lucide-react';

interface SocialAccount {
  id: string;
  platform: string;
  account_username: string;
  account_display_name: string;
  account_avatar_url: string;
  connection_status: string;
  is_active: boolean;
  followers_count: number;
  profile_url: string;
  token_expires_at: string | null;
  extra_data?: Record<string, any> | null;
  brand_id: string | null;
  last_synced_at: string | null;
  created_at: string;
}

interface Brand {
  id: string;
  name: string;
  description: string;
  logo_url: string;
  brand_color: string;
  is_default: boolean;
}

const CONNECTION_STATUS_UI: Record<string, { label: string; color: string; icon: typeof CheckCircle }> = {
  connected:  { label: 'Connected',  color: 'text-success bg-success-soft', icon: CheckCircle },
  expired:    { label: 'Token expired', color: 'text-warning bg-warning-soft', icon: AlertCircle },
  error:      { label: 'Error',      color: 'text-destructive bg-destructive-soft', icon: XCircle },
  pending:    { label: 'Pending',    color: 'text-muted-foreground bg-muted', icon: RefreshCw },
};

export default function AccountsPage() {
  const { user } = useAuth();
  const { role } = useWorkspace();
  const showGroups = !!role && role !== 'client';
  const { toast } = useToast();
  const searchParams = useSearchParams();

  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(true);
  const [connectingPlatform, setConnectingPlatform] = useState<string | null>(null);
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const [showConnectDialog, setShowConnectDialog] = useState(false);
  const [showBrandDialog, setShowBrandDialog] = useState(false);
  const [selectedBrandId, setSelectedBrandId] = useState<string>('');
  const [tokenForm, setTokenForm] = useState({ platform: '', token: '', username: '', displayName: '', channelId: '' });
  const [tokenMode, setTokenMode] = useState(false);
  const [activeTab, setActiveTab] = useState('accounts');
  const [brandForm, setBrandForm] = useState({ name: '', description: '', brand_color: '#2563eb' });
  const [savingBrand, setSavingBrand] = useState(false);

  const fetchData = useCallback(async () => {
    if (!user) return;
    const [acctRes, brandRes] = await Promise.all([
      supabase.from('social_accounts').select('*').eq('user_id', user.id).order('created_at'),
      supabase.from('brands').select('*').eq('user_id', user.id).order('created_at'),
    ]);
    const loadErr = acctRes.error ?? brandRes.error;
    if (loadErr) toast({ title: 'Could not load accounts', description: loadErr.message, variant: 'destructive' });
    setAccounts(acctRes.data ?? []);
    setBrands(brandRes.data ?? []);
    const defaultBrand = brandRes.data?.find((b) => b.is_default);
    if (defaultBrand && !selectedBrandId) setSelectedBrandId(defaultBrand.id);
    setLoading(false);
  }, [user]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Realtime sync for social_accounts
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel('accounts-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'social_accounts', filter: `user_id=eq.${user.id}` }, () => fetchData())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, fetchData]);

  // Handle OAuth callback success/error
  useEffect(() => {
    const connected = searchParams.get('connected');
    const error = searchParams.get('error');
    if (connected) {
      toast({ title: `${PLATFORM_META[connected]?.label ?? connected} connected successfully!`, variant: 'success' });
      fetchData();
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
        save_failed: 'Connected, but saving the account failed. Please try again.',
        connection_failed: 'The connection failed. Please try again.',
      };
      toast({ title: 'Connection failed', description: OAUTH_ERRORS[error] ?? error.slice(0, 300), variant: 'destructive' });
      window.history.replaceState({}, '', '/dashboard/accounts');
    }
  }, [searchParams]);

  // Clear the loading state if the user comes back with the browser Back button
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) setConnectingPlatform(null); };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  const handleOAuthConnect = async (platform: string) => {
    let redirecting = false;
    setConnectingPlatform(platform);
    try {
      const result = await initiateOAuth(platform, selectedBrandId || undefined);
      if (result.error) {
        toast({ title: 'Connection error', description: result.error, variant: 'destructive' });
        return;
      }
      if (result.mode === 'token') {
        setTokenForm({ platform, token: '', username: '', displayName: '', channelId: '' });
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
      if (!redirecting) setConnectingPlatform(null);
    }
  };

  const isPlatformConnected = (platform: string) =>
    accounts.some((a) => a.platform === platform && a.is_active && a.connection_status === 'connected');

  const handlePlatformClick = (platform: string) => {
    if (connectingPlatform) return;
    const label = PLATFORM_META[platform]?.label ?? platform;
    if (isPlatformConnected(platform) && !window.confirm(`${label} is already connected. Connect again or add another ${label} account?`)) return;
    handleOAuthConnect(platform);
  };

  const handleTokenConnect = async () => {
    if (!tokenForm.token || !tokenForm.platform) return;
    setConnectingPlatform(tokenForm.platform);
    try {
      const result = await connectWithToken(
        tokenForm.platform, tokenForm.token,
        tokenForm.username || tokenForm.platform,
        tokenForm.displayName || tokenForm.platform,
        selectedBrandId || undefined,
        tokenForm.channelId || undefined
      );
      if (result.error) throw new Error(result.error);
      toast({ title: `${PLATFORM_META[tokenForm.platform]?.label} connected!`, variant: 'success' });
      setShowConnectDialog(false);
      setTokenMode(false);
      fetchData();
    } catch (err: any) {
      toast({ title: 'Connection failed', description: err.message, variant: 'destructive' });
    } finally {
      setConnectingPlatform(null);
    }
  };

  const handleDisconnect = async (accountId: string, platform: string) => {
    setDisconnectingId(accountId);
    try {
      const result = await disconnectAccount(accountId);
      if (result.error) throw new Error(result.error);
      toast({ title: `${PLATFORM_META[platform]?.label ?? platform} disconnected` });
      fetchData();
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setDisconnectingId(null);
    }
  };

  const handleDeleteAccount = async (accountId: string) => {
    if (!window.confirm('Remove this account? Scheduled posts for it will not be published.')) return;
    const { error } = await supabase.from('social_accounts').delete().eq('id', accountId);
    if (error) { toast({ title: 'Could not remove account', description: error.message, variant: 'destructive' }); return; }
    setAccounts((prev) => prev.filter((a) => a.id !== accountId));
    toast({ title: 'Account removed' });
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
      fetchData();
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setSavingBrand(false);
    }
  };

  const connectedPlatforms = new Set(accounts.filter((a) => a.is_active).map((a) => a.platform));
  const totalFollowers = accounts.reduce((s, a) => s + (a.followers_count ?? 0), 0);

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Social accounts"
        description="Connect and manage all your social media accounts"
        actions={
          <>
            <Button variant="outline" onClick={() => setShowBrandDialog(true)}>
              <Briefcase className="mr-1.5 h-4 w-4" />New brand
            </Button>
            <Button onClick={() => { setTokenMode(false); setShowConnectDialog(true); }}>
              <Plus className="mr-1.5 h-4 w-4" />Connect account
            </Button>
          </>
        }
      />

      <StatGrid columns={4} className="mb-6">
        <StatCard label="Connected accounts" value={accounts.filter((a) => a.is_active).length} tone="primary" />
        <StatCard label="Total followers" value={totalFollowers.toLocaleString('en-IN')} tone="info" />
        <StatCard label="Platforms" value={connectedPlatforms.size} tone="success" />
        <StatCard label="Brands" value={brands.length} />
      </StatGrid>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="accounts">Connected accounts</TabsTrigger>
          <TabsTrigger value="platforms">Add platform</TabsTrigger>
          <TabsTrigger value="brands">Brands</TabsTrigger>
          {showGroups && <TabsTrigger value="groups">Groups</TabsTrigger>}
        </TabsList>

        {/* CONNECTED ACCOUNTS */}
        <TabsContent value="accounts">
          {loading ? (
            <div className="flex justify-center py-16"><Spinner label="Loading accounts" className="h-6 w-6" /></div>
          ) : accounts.length === 0 ? (
            <EmptyState
              icon={Globe}
              title="No accounts connected yet"
              description="Connect a platform to start publishing from SocioVik."
              actionLabel="Connect your first account"
              onAction={() => setActiveTab('platforms')}
            />
          ) : (
            <MotionList className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {accounts.map((account) => {
                const meta = PLATFORM_META[account.platform];
                const statusUi = CONNECTION_STATUS_UI[account.connection_status] ?? CONNECTION_STATUS_UI.error;
                const StatusIcon = statusUi.icon;
                const brand = brands.find((b) => b.id === account.brand_id);
                return (
                  <div key={account.id} className="rounded-xl border border-border/70 bg-card p-4 shadow-card transition-shadow hover:shadow-card-hover sm:p-5">
                    <div>
                      <div className="flex items-start gap-3">
                        {/* Avatar / icon */}
                        <div className="relative flex-shrink-0">
                          <Avatar className="h-12 w-12">
                            <AvatarImage src={account.account_avatar_url || undefined} alt="" referrerPolicy="no-referrer" className="object-cover" />
                            <AvatarFallback className="bg-muted text-lg font-bold text-muted-foreground">
                              <PlatformIcon platform={account.platform} className="h-6 w-6" />
                            </AvatarFallback>
                          </Avatar>
                          <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-card flex items-center justify-center border border-border text-xs font-bold" style={{ color: meta?.color }}>
                            <PlatformIcon platform={account.platform} className="h-3 w-3" />
                          </div>
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-base font-semibold text-foreground truncate">{account.account_display_name}</p>
                              <p className="text-sm text-muted-foreground">@{(account.account_username ?? '').replace(/^@+/, '')} · {meta?.label}</p>
                            </div>
                            <div className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold flex-shrink-0 ${statusUi.color}`}>
                              <StatusIcon className="w-3.5 h-3.5" aria-hidden="true" />
                              {statusUi.label}
                            </div>
                          </div>

                          <div className="flex items-center gap-3 mt-2 text-sm text-muted-foreground">
                            {account.followers_count > 0 && (
                              <span className="flex items-center gap-1">
                                <Users className="w-3.5 h-3.5" />{account.followers_count.toLocaleString('en-IN')}
                              </span>
                            )}
                            {brand && (
                              <span className="flex items-center gap-1">
                                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: brand.brand_color }} />
                                {brand.name}
                              </span>
                            )}
                          </div>

                          {(account.connection_status === 'expired' || account.connection_status === 'error') && (
                            <div className="mt-3 p-3 bg-destructive-soft rounded-lg text-sm text-destructive space-y-0.5">
                              <p>
                                {account.extra_data?.last_error ?? account.extra_data?.error_message
                                  ?? (account.connection_status === 'expired' ? 'The access token has expired.' : 'The connection reported an error.')}
                              </p>
                              {account.token_expires_at && (
                                <p>
                                  Token {new Date(account.token_expires_at) < new Date() ? 'expired' : 'expires'} {new Date(account.token_expires_at).toLocaleString('en-IN')}
                                </p>
                              )}
                            </div>
                          )}

                          {account.platform === 'pinterest' && account.connection_status === 'connected' && (
                            <PinterestBoardPicker
                              accountId={account.id}
                              boardId={account.extra_data?.default_board_id}
                              boardName={account.extra_data?.default_board_name}
                              onSaved={fetchData}
                            />
                          )}

                          <div className="flex flex-wrap items-center gap-1.5 mt-3 -ml-2">
                            {(account.connection_status === 'expired' || account.connection_status === 'error') && (
                              <Button size="sm" className="gap-1.5 px-3"
                                onClick={() => handleOAuthConnect(account.platform)} disabled={!!connectingPlatform} pending={connectingPlatform === account.platform}>
                                <RefreshCw className="w-4 h-4" />
                                Reconnect
                              </Button>
                            )}
                            {account.profile_url && (
                              <Button variant="ghost" size="sm" className="gap-1.5 px-3" asChild>
                                <a href={account.profile_url} target="_blank" rel="noopener noreferrer">
                                  <ExternalLink className="w-4 h-4" />View
                                </a>
                              </Button>
                            )}
                            <Button
                              variant="ghost" size="sm"
                              className="gap-1.5 px-3 text-muted-foreground hover:bg-destructive-soft hover:text-destructive"
                              onClick={() => handleDisconnect(account.id, account.platform)}
                              pending={disconnectingId === account.id}
                            >
                              <XCircle className="w-4 h-4" />
                              Disconnect
                            </Button>
                            <Button
                              variant="ghost" size="sm"
                              className="gap-1.5 px-3 text-muted-foreground hover:bg-destructive-soft hover:text-destructive"
                              onClick={() => handleDeleteAccount(account.id)}
                            >
                              <Trash2 className="w-4 h-4" />Remove
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </MotionList>
          )}
        </TabsContent>

        {/* ADD PLATFORM */}
        <TabsContent value="platforms">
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
              const isConnected = isPlatformConnected(platform);
              const isConnecting = connectingPlatform === platform;
              return (
                <button
                  key={platform}
                  onClick={() => handlePlatformClick(platform)}
                  disabled={!!connectingPlatform}
                  className={`relative flex flex-col items-center gap-2.5 p-4 min-h-[8rem] rounded-xl border transition-colors text-center disabled:opacity-70 ${
                    isConnected
                      ? 'border-success/30 bg-success-soft'
                      : 'border-border/70 bg-card lift'
                  }`}
                >
                  {isConnected && (
                    <div className="absolute top-2 right-2 text-success" aria-hidden="true">
                      <CheckCircle className="w-5 h-5" />
                    </div>
                  )}
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center text-xl font-bold text-white"
                    style={{ backgroundColor: meta.color === '#000000' ? '#1a1a1a' : meta.color }}>
                    {meta.icon}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-foreground">{meta.label}</p>
                    <p className={`text-xs mt-0.5 ${isConnected ? 'font-semibold text-success' : 'text-muted-foreground'}`}>{isConnected ? 'Connected' : meta.tokenBased ? 'Token auth' : 'OAuth'}</p>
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
                const brandAccounts = accounts.filter((a) => a.brand_id === brand.id);
                return (
                  <div key={brand.id} className="rounded-xl border border-border/70 bg-card p-4 shadow-card sm:p-5">
                    <div>
                      <div className="flex items-center gap-3 mb-3">
                        <div className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold text-lg"
                          style={{ backgroundColor: brand.brand_color }}>
                          {brand.name[0]}
                        </div>
                        <div>
                          <div className="flex items-center gap-1.5">
                            <p className="text-base font-semibold text-foreground">{brand.name}</p>
                            {brand.is_default && <Badge variant="info">Default</Badge>}
                          </div>
                          {brand.description && <p className="text-sm text-muted-foreground">{brand.description}</p>}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {brandAccounts.length === 0 ? (
                          <p className="text-sm text-muted-foreground">No accounts linked</p>
                        ) : brandAccounts.map((a) => (
                          <span key={a.id} className="text-xs bg-muted text-muted-foreground px-2.5 py-1 rounded-full capitalize">{a.platform}</span>
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground mt-2">{brandAccounts.length} account{brandAccounts.length !== 1 ? 's' : ''}</p>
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
            <AccountGroups accounts={accounts} />
          </TabsContent>
        )}
      </Tabs>

      {/* Connect Dialog */}
      <Dialog open={showConnectDialog} onOpenChange={(o) => { setShowConnectDialog(o); if (!o) setTokenMode(false); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tokenMode ? `Connect ${PLATFORM_META[tokenForm.platform]?.label}` : 'Connect a platform'}</DialogTitle>
          </DialogHeader>
          {tokenMode ? (
            <div className="space-y-4 pt-2">
              <div>
                <Label className="text-sm font-medium text-foreground mb-1.5 block">
                  {tokenForm.platform === 'telegram' ? 'Bot Token' : 'Access Token'}
                </Label>
                <Input
                  type="password"
                  placeholder={tokenForm.platform === 'telegram' ? '123456:ABC-DEF...' : 'Enter token...'}
                  value={tokenForm.token}
                  onChange={(e) => setTokenForm({ ...tokenForm, token: e.target.value })}
                  className="h-10"
                />
                {tokenForm.platform === 'telegram' && (
                  <p className="text-xs text-muted-foreground mt-1">Create a bot via <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer" className="text-primary underline">@BotFather</a> to get your token.</p>
                )}
              </div>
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
                disabled={!tokenForm.token || !!connectingPlatform}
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
                const isConnected = isPlatformConnected(platform);
                return (
                  <button
                    key={platform}
                    onClick={() => handlePlatformClick(platform)}
                    disabled={!!connectingPlatform}
                    className={`relative flex flex-col items-center gap-2 p-3 rounded-xl border transition-colors ${
                      isConnected ? 'border-success/30 bg-success-soft' : 'border-border/70 hover:border-primary/40 hover:bg-accent'
                    } ${connectingPlatform && !isConnecting ? 'opacity-50' : ''}`}
                  >
                    {isConnected && <CheckCircle className="absolute top-1.5 right-1.5 w-4 h-4 text-success" aria-hidden="true" />}
                    <div className="w-9 h-9 rounded-lg flex items-center justify-center text-lg font-bold text-white"
                      style={{ backgroundColor: meta.color === '#000000' ? '#1a1a1a' : meta.color }}>
                      {isConnecting ? <Loader2 className="w-4 h-4 animate-spin" /> : meta.icon}
                    </div>
                    <span className="text-xs text-foreground font-medium leading-tight text-center">{meta.label}</span>
                    {(isConnecting || isConnected) && (
                      <span className={`text-xs font-medium ${isConnecting ? 'text-primary' : 'text-success'}`}>{isConnecting ? 'Opening...' : 'Connected'}</span>
                    )}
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
