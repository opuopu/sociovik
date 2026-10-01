'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import { Loader2, User, Lock, Shield, Zap } from 'lucide-react';

export default function SettingsPage() {
  const { user, profile, refreshProfile } = useAuth();
  const { toast } = useToast();
  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [automationEnabled, setAutomationEnabled] = useState(
    profile?.automation_enabled ?? true
  );
  const [savingAutomation, setSavingAutomation] = useState(false);

  const initials = profile?.full_name
    ? profile.full_name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
    : user?.email?.[0]?.toUpperCase() ?? 'U';

  const handleSaveProfile = async () => {
    if (!user) return;
    setSavingProfile(true);
    try {
      const { error } = await supabase
        .from('users_profile')
        .update({ full_name: fullName })
        .eq('id', user.id);
      if (error) throw error;
      await refreshProfile();
      toast({ title: 'Profile updated' });
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async () => {
    if (!newPassword || newPassword.length < 8) {
      toast({ title: 'Password too short', description: 'Minimum 8 characters required.', variant: 'destructive' });
      return;
    }
    setSavingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      toast({ title: 'Password updated successfully' });
      setNewPassword('');
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSaveAutomation = async (enabled: boolean) => {
    if (!user) return;
    setSavingAutomation(true);
    setAutomationEnabled(enabled);
    try {
      const { error } = await supabase
        .from('users_profile')
        .update({ automation_enabled: enabled })
        .eq('id', user.id);
      if (error) throw error;
      await refreshProfile();
      toast({ title: enabled ? 'Automation enabled' : 'Automation paused' });
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setSavingAutomation(false);
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-3xl animate-fade-in">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900">Settings</h1>
        <p className="text-gray-500 mt-1">Manage your account settings and preferences.</p>
      </div>

      {/* Profile section */}
      <Card className="border-gray-100 shadow-none mb-6">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold text-gray-900 flex items-center gap-2">
            <User className="w-4 h-4" />Profile
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-center gap-4">
            <Avatar className="w-16 h-16">
              <AvatarImage src={profile?.avatar_url} />
              <AvatarFallback className="bg-blue-100 text-blue-700 text-xl font-bold">{initials}</AvatarFallback>
            </Avatar>
            <div>
              <p className="text-sm font-semibold text-gray-900">{profile?.full_name || 'No name set'}</p>
              <p className="text-sm text-gray-500">{user?.email}</p>
            </div>
          </div>

          <Separator />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label className="text-xs font-medium text-gray-600 mb-1.5 block">Full name</Label>
              <Input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your full name"
                className="h-9"
              />
            </div>
            <div>
              <Label className="text-xs font-medium text-gray-600 mb-1.5 block">Email address</Label>
              <Input
                value={user?.email ?? ''}
                disabled
                className="h-9 bg-gray-50 text-gray-500 cursor-not-allowed"
              />
            </div>
          </div>

          <Button
            onClick={handleSaveProfile}
            disabled={savingProfile}
            className="bg-blue-600 hover:bg-blue-700 text-white h-9"
          >
            {savingProfile ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Save changes'}
          </Button>
        </CardContent>
      </Card>

      {/* Password section */}
      <Card className="border-gray-100 shadow-none mb-6">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold text-gray-900 flex items-center gap-2">
            <Lock className="w-4 h-4" />Password
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="max-w-xs">
            <Label className="text-xs font-medium text-gray-600 mb-1.5 block">New password</Label>
            <Input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Min. 8 characters"
              className="h-9"
            />
          </div>
          <Button
            onClick={handleChangePassword}
            disabled={savingPassword || !newPassword}
            variant="outline"
            className="h-9"
          >
            {savingPassword ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Update password'}
          </Button>
        </CardContent>
      </Card>

      {/* Automation Settings */}
      <Card className="border-gray-100 shadow-none mb-6">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold text-gray-900 flex items-center gap-2">
            <Zap className="w-4 h-4" />Automation
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-gray-500">
            SocioVik&apos;s built-in scheduler automatically publishes your scheduled posts, retries failed posts, and manages your content queue — no external tools needed.
          </p>
          <div className="flex items-center justify-between py-3 px-4 bg-gray-50 rounded-xl border border-gray-100">
            <div>
              <p className="text-sm font-medium text-gray-900">Automatic scheduling</p>
              <p className="text-xs text-gray-500 mt-0.5">Publish scheduled posts automatically at the set time</p>
            </div>
            <Switch
              checked={automationEnabled}
              onCheckedChange={handleSaveAutomation}
              disabled={savingAutomation}
              className="data-[state=checked]:bg-blue-600"
            />
          </div>
          <div className="flex items-center justify-between py-3 px-4 bg-gray-50 rounded-xl border border-gray-100">
            <div>
              <p className="text-sm font-medium text-gray-900">Auto-retry failed posts</p>
              <p className="text-xs text-gray-500 mt-0.5">Automatically retry failed posts up to 3 times</p>
            </div>
            <Switch
              checked={true}
              disabled
              className="data-[state=checked]:bg-blue-600"
            />
          </div>
          <div className="flex items-center justify-between py-3 px-4 bg-gray-50 rounded-xl border border-gray-100">
            <div>
              <p className="text-sm font-medium text-gray-900">Daily token reset</p>
              <p className="text-xs text-gray-500 mt-0.5">
                {profile?.plan === 'free'
                  ? 'Free plan: 150 tokens reset every 24 hours'
                  : 'Paid plan: tokens reset monthly'}
              </p>
            </div>
            <Switch
              checked={true}
              disabled
              className="data-[state=checked]:bg-blue-600"
            />
          </div>
        </CardContent>
      </Card>

      {/* Account danger zone */}
      <Card className="border-red-100 shadow-none">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold text-red-600 flex items-center gap-2">
            <Shield className="w-4 h-4" />Danger zone
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-gray-900">Sign out of all devices</p>
              <p className="text-xs text-gray-500">Remove all active sessions</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="border-red-200 text-red-600 hover:bg-red-50"
              onClick={async () => {
                await supabase.auth.signOut({ scope: 'global' });
                toast({ title: 'Signed out from all devices' });
              }}
            >
              Sign out all
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
