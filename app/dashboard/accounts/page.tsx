'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { initiateOAuth, connectWithToken, disconnectAccount, PLATFORM_META, ALL_PLATFORMS } from '@/lib/social';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { useSearchParams } from 'next/navigation';
import {
  Plus, Loader2, CheckCircle, XCircle, AlertCircle, ExternalLink,
  RefreshCw, Trash2, Globe, Users, Settings, Briefcase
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
  connected:  { label: 'Connected',  color: 'text-green-600 bg-green-50 border-green-100', icon: CheckCircle },
  expired:    { label: 'Token expired', color: 'text-yellow-600 bg-yellow-50 border-yellow-100', icon: AlertCircle },
  error:      { label: 'Error',      color: 'text-red-600 bg-red-50 border-red-100', icon: XCircle },
  pending:    { label: 'Pending',    color: 'text-gray-500 bg-gray-100 border-gray-200', icon: RefreshCw },
};

export default function AccountsPage() {
  const { user } = useAuth();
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
      toast({ title: `${PLATFORM_META[connected]?.label ?? connected} connected successfully!` });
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
      toast({ title: `${PLATFORM_META[tokenForm.platform]?.label} connected!` });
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
      toast({ title: 'Brand created' });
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
    <div className="p-6 lg:p-8 max-w-6xl animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Social Accounts</h1>
          <p className="text-sm text-gray-500 mt-0.5">Connect and manage all your social media accounts</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowBrandDialog(true)} className="gap-1.5 h-9">
            <Briefcase className="w-3.5 h-3.5" />New brand
          </Button>
          <Button size="sm" onClick={() => { setTokenMode(false); setShowConnectDialog(true); }} className="gap-1.5 h-9 bg-blue-600 hover:bg-blue-700 text-white">
            <Plus className="w-3.5 h-3.5" />Connect account
          </Button>
        </div>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {[
          { label: 'Connected accounts', value: accounts.filter((a) => a.is_active).length, icon: Globe },
          { label: 'Total followers', value: totalFollowers.toLocaleString('en-IN'), icon: Users },
          { label: 'Platforms', value: connectedPlatforms.size, icon: CheckCircle },
          { label: 'Brands', value: brands.length, icon: Briefcase },
        ].map((s) => (
          <Card key={s.label} className="border-gray-100 shadow-none">
            <CardContent className="p-4">
              <div className="w-8 h-8 bg-blue-50 rounded-lg flex items-center justify-center mb-2">
                <s.icon className="w-4 h-4 text-blue-600" />
              </div>
              <p className="text-xl font-bold text-gray-900">{s.value}</p>
              <p className="text-xs text-gray-500">{s.label}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="mb-6 bg-gray-100">
          <TabsTrigger value="accounts">Connected Accounts</TabsTrigger>
          <TabsTrigger value="platforms">Add Platform</TabsTrigger>
          <TabsTrigger value="brands">Brands</TabsTrigger>
        </TabsList>

        {/* CONNECTED ACCOUNTS */}
        <TabsContent value="accounts">
          {loading ? (
            <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-blue-600" /></div>
          ) : accounts.length === 0 ? (
            <div className="text-center py-20 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
              <Globe className="w-10 h-10 text-gray-300 mx-auto mb-3" />
              <p className="text-sm text-gray-500 mb-3">No accounts connected yet</p>
              <Button size="sm" className="bg-blue-600 hover:bg-blue-700 text-white" onClick={() => setActiveTab('platforms')}>
                Connect your first account
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {accounts.map((account) => {
                const meta = PLATFORM_META[account.platform];
                const statusUi = CONNECTION_STATUS_UI[account.connection_status] ?? CONNECTION_STATUS_UI.error;
                const StatusIcon = statusUi.icon;
                const brand = brands.find((b) => b.id === account.brand_id);
                return (
                  <Card key={account.id} className="border-gray-100 shadow-none hover:border-blue-100 transition-all">
                    <CardContent className="p-4">
                      <div className="flex items-start gap-3">
                        {/* Avatar / icon */}
                        <div className="relative flex-shrink-0">
                          {account.account_avatar_url ? (
                            <img src={account.account_avatar_url} alt="" className="w-11 h-11 rounded-full object-cover" />
                          ) : (
                            <div className="w-11 h-11 rounded-full bg-gray-100 flex items-center justify-center text-lg font-bold text-gray-600">
                              {meta?.icon ?? account.platform[0].toUpperCase()}
                            </div>
                          )}
                          <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-white flex items-center justify-center border border-gray-100 text-xs font-bold" style={{ color: meta?.color }}>
                            {meta?.icon ?? account.platform[0]}
                          </div>
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-gray-900 truncate">{account.account_display_name}</p>
                              <p className="text-xs text-gray-500">@{(account.account_username ?? '').replace(/^@+/, '')} · {meta?.label}</p>
                            </div>
                            <div className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border flex-shrink-0 ${statusUi.color}`}>
                              <StatusIcon className="w-3 h-3" />
                              {statusUi.label}
                            </div>
                          </div>

                          <div className="flex items-center gap-3 mt-2 text-xs text-gray-500">
                            {account.followers_count > 0 && (
                              <span className="flex items-center gap-1">
                                <Users className="w-3 h-3" />{account.followers_count.toLocaleString('en-IN')}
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
                            <div className="mt-2 p-2 bg-red-50 rounded-lg text-xs text-red-700 space-y-0.5">
                              <p>
                                {account.extra_data?.last_error ?? account.extra_data?.error_message
                                  ?? (account.connection_status === 'expired' ? 'The access token has expired.' : 'The connection reported an error.')}
                              </p>
                              {account.token_expires_at && (
                                <p className="text-red-500">
                                  Token {new Date(account.token_expires_at) < new Date() ? 'expired' : 'expires'} {new Date(account.token_expires_at).toLocaleString('en-IN')}
                                </p>
                              )}
                            </div>
                          )}

                          <div className="flex items-center gap-1.5 mt-3">
                            {(account.connection_status === 'expired' || account.connection_status === 'error') && (
                              <Button size="sm" className="h-7 text-xs gap-1 px-2 bg-blue-600 hover:bg-blue-700 text-white"
                                onClick={() => handleOAuthConnect(account.platform)} disabled={!!connectingPlatform}>
                                {connectingPlatform === account.platform ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                                Reconnect
                              </Button>
                            )}
                            {account.profile_url && (
                              <Button variant="ghost" size="sm" className="h-7 text-xs gap-1 px-2" asChild>
                                <a href={account.profile_url} target="_blank" rel="noopener noreferrer">
                                  <ExternalLink className="w-3 h-3" />View
                                </a>
                              </Button>
                            )}
                            <Button
                              variant="ghost" size="sm"
                              className="h-7 text-xs gap-1 px-2 text-gray-500 hover:text-red-500"
                              onClick={() => handleDisconnect(account.id, account.platform)}
                              disabled={disconnectingId === account.id}
                            >
                              {disconnectingId === account.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <XCircle className="w-3 h-3" />}
                              Disconnect
                            </Button>
                            <Button
                              variant="ghost" size="sm"
                              className="h-7 text-xs gap-1 px-2 text-gray-400 hover:text-red-400"
                              onClick={() => handleDeleteAccount(account.id)}
                            >
                              <Trash2 className="w-3 h-3" />Remove
                            </Button>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* ADD PLATFORM */}
        <TabsContent value="platforms">
          <div className="mb-4">
            <Label className="text-xs font-medium text-gray-600 mb-2 block">Connect to brand</Label>
            <div className="flex flex-wrap gap-2">
              {brands.map((b) => (
                <button
                  key={b.id}
                  onClick={() => setSelectedBrandId(b.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${selectedBrandId === b.id ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600 hover:border-gray-300'}`}
                >
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: b.brand_color }} />
                  {b.name}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {ALL_PLATFORMS.map((platform) => {
              const meta = PLATFORM_META[platform];
              const isConnected = isPlatformConnected(platform);
              const isConnecting = connectingPlatform === platform;
              return (
                <button
                  key={platform}
                  onClick={() => handlePlatformClick(platform)}
                  disabled={!!connectingPlatform}
                  className={`relative flex flex-col items-center gap-2.5 p-4 rounded-xl border transition-all text-center ${
                    isConnected
                      ? 'border-green-200 bg-green-50'
                      : 'border-gray-100 bg-white hover:border-blue-200 hover:shadow-sm'
                  }`}
                >
                  {isConnected && (
                    <div className="absolute top-2 right-2 w-4 h-4 bg-green-500 rounded-full flex items-center justify-center">
                      <CheckCircle className="w-3 h-3 text-white" />
                    </div>
                  )}
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center text-xl font-bold text-white"
                    style={{ backgroundColor: meta.color === '#000000' ? '#1a1a1a' : meta.color }}>
                    {meta.icon}
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-gray-900">{meta.label}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{isConnected ? 'Connected' : meta.tokenBased ? 'Token auth' : 'OAuth'}</p>
                  </div>
                  {isConnecting && (
                    <div className="absolute inset-0 bg-white/80 rounded-xl flex items-center justify-center">
                      <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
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
            <div className="text-center py-16 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
              <Briefcase className="w-10 h-10 text-gray-300 mx-auto mb-3" />
              <p className="text-sm text-gray-500 mb-3">No brands yet</p>
              <Button size="sm" className="bg-blue-600 hover:bg-blue-700 text-white" onClick={() => setShowBrandDialog(true)}>
                Create your first brand
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {brands.map((brand) => {
                const brandAccounts = accounts.filter((a) => a.brand_id === brand.id);
                return (
                  <Card key={brand.id} className="border-gray-100 shadow-none">
                    <CardContent className="p-4">
                      <div className="flex items-center gap-3 mb-3">
                        <div className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold text-lg"
                          style={{ backgroundColor: brand.brand_color }}>
                          {brand.name[0]}
                        </div>
                        <div>
                          <div className="flex items-center gap-1.5">
                            <p className="text-sm font-semibold text-gray-900">{brand.name}</p>
                            {brand.is_default && <Badge className="text-xs bg-blue-50 text-blue-700 border-blue-100">Default</Badge>}
                          </div>
                          {brand.description && <p className="text-xs text-gray-500">{brand.description}</p>}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {brandAccounts.length === 0 ? (
                          <p className="text-xs text-gray-400">No accounts linked</p>
                        ) : brandAccounts.map((a) => (
                          <span key={a.id} className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full capitalize">{a.platform}</span>
                        ))}
                      </div>
                      <p className="text-xs text-gray-400 mt-2">{brandAccounts.length} account{brandAccounts.length !== 1 ? 's' : ''}</p>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>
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
                <Label className="text-xs font-medium text-gray-600 mb-1.5 block">
                  {tokenForm.platform === 'telegram' ? 'Bot Token' : 'Access Token'}
                </Label>
                <Input
                  type="password"
                  placeholder={tokenForm.platform === 'telegram' ? '123456:ABC-DEF...' : 'Enter token...'}
                  value={tokenForm.token}
                  onChange={(e) => setTokenForm({ ...tokenForm, token: e.target.value })}
                  className="h-9"
                />
                {tokenForm.platform === 'telegram' && (
                  <p className="text-xs text-gray-400 mt-1">Create a bot via <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">@BotFather</a> to get your token.</p>
                )}
              </div>
              {tokenForm.platform === 'telegram' && (
                <div>
                  <Label className="text-xs font-medium text-gray-600 mb-1.5 block">Channel / Chat ID (optional)</Label>
                  <Input
                    placeholder="e.g. @mychannel or -100123456"
                    value={tokenForm.channelId}
                    onChange={(e) => setTokenForm({ ...tokenForm, channelId: e.target.value })}
                    className="h-9"
                  />
                </div>
              )}
              <Button
                onClick={handleTokenConnect}
                disabled={!tokenForm.token || !!connectingPlatform}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white"
              >
                {connectingPlatform ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Connect'}
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 pt-2">
              {ALL_PLATFORMS.map((platform) => {
                const meta = PLATFORM_META[platform];
                const isConnecting = connectingPlatform === platform;
                const isConnected = isPlatformConnected(platform);
                return (
                  <button
                    key={platform}
                    onClick={() => handlePlatformClick(platform)}
                    disabled={!!connectingPlatform}
                    className={`relative flex flex-col items-center gap-2 p-3 rounded-xl border transition-all ${
                      isConnected ? 'border-green-200 bg-green-50' : 'border-gray-100 hover:border-blue-200 hover:bg-blue-50'
                    } ${connectingPlatform && !isConnecting ? 'opacity-50' : ''}`}
                  >
                    {isConnected && <CheckCircle className="absolute top-1.5 right-1.5 w-4 h-4 text-green-500" />}
                    <div className="w-9 h-9 rounded-lg flex items-center justify-center text-lg font-bold text-white"
                      style={{ backgroundColor: meta.color === '#000000' ? '#1a1a1a' : meta.color }}>
                      {isConnecting ? <Loader2 className="w-4 h-4 animate-spin" /> : meta.icon}
                    </div>
                    <span className="text-xs text-gray-600 font-medium leading-tight text-center">{meta.label}</span>
                    {(isConnecting || isConnected) && (
                      <span className={`text-xs ${isConnecting ? 'text-blue-600' : 'text-green-600'}`}>{isConnecting ? 'Opening...' : 'Connected'}</span>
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
              <Label className="text-xs font-medium text-gray-600 mb-1.5 block">Brand name</Label>
              <Input placeholder="e.g. My Startup" value={brandForm.name} onChange={(e) => setBrandForm({ ...brandForm, name: e.target.value })} className="h-9" />
            </div>
            <div>
              <Label className="text-xs font-medium text-gray-600 mb-1.5 block">Description (optional)</Label>
              <Input placeholder="What is this brand about?" value={brandForm.description} onChange={(e) => setBrandForm({ ...brandForm, description: e.target.value })} className="h-9" />
            </div>
            <div>
              <Label className="text-xs font-medium text-gray-600 mb-1.5 block">Brand color</Label>
              <div className="flex items-center gap-2">
                <input type="color" value={brandForm.brand_color} onChange={(e) => setBrandForm({ ...brandForm, brand_color: e.target.value })} className="w-10 h-9 rounded border border-gray-200 cursor-pointer p-0.5" />
                <Input value={brandForm.brand_color} onChange={(e) => setBrandForm({ ...brandForm, brand_color: e.target.value })} className="h-9 font-mono text-sm" />
              </div>
            </div>
            <Button onClick={handleSaveBrand} disabled={!brandForm.name.trim() || savingBrand} className="w-full bg-blue-600 hover:bg-blue-700 text-white">
              {savingBrand ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create brand'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
