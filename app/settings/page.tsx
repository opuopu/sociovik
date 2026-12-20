'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useToast } from '@/hooks/use-toast';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { startRouteProgress } from '@/components/ux/route-progress';
import { User, Lock, Shield } from 'lucide-react';

export default function SettingsPage() {
  const { user, profile, refreshProfile } = useAuth();
  const { toast } = useToast();
  const router = useRouter();
  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setFullName(profile.full_name ?? '');
  }, [profile]);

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
      toast({ title: 'Profile updated', variant: 'success' });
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
      toast({ title: 'Password updated successfully', variant: 'success' });
      setNewPassword('');
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader title="Settings" description="Manage your account settings and preferences." />

      <div className="space-y-6">
      {/* Profile section */}
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-3 lg:gap-6">
        <h2 className="flex items-center gap-2.5 self-start text-lg font-semibold leading-snug lg:pt-6">
          <User className="h-5 w-5 text-muted-foreground" aria-hidden="true" />Profile
        </h2>
        <Card className="lg:col-span-2">
          <CardContent className="space-y-5 pt-6">
            <div className="flex items-center gap-4">
              <Avatar className="h-16 w-16">
                <AvatarImage src={profile?.avatar_url} />
                <AvatarFallback className="bg-accent text-xl font-bold text-accent-foreground">{initials}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="truncate font-semibold text-foreground">{profile?.full_name || 'No name set'}</p>
                <p className="truncate text-sm text-muted-foreground">{user?.email}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="full-name">Full name</Label>
                <Input
                  id="full-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="account-email">Email address</Label>
                <Input
                  id="account-email"
                  value={user?.email ?? ''}
                  disabled
                />
              </div>
            </div>

            <Button
              className="w-full sm:w-auto"
              pending={savingProfile}
              onClick={handleSaveProfile}
              disabled={savingProfile}
            >
              Save changes
            </Button>
          </CardContent>
        </Card>
      </section>

      {/* Password section */}
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-3 lg:gap-6">
        <h2 className="flex items-center gap-2.5 self-start text-lg font-semibold leading-snug lg:pt-6">
          <Lock className="h-5 w-5 text-muted-foreground" aria-hidden="true" />Password
        </h2>
        <Card className="lg:col-span-2">
          <CardContent className="space-y-4 pt-6">
            <div className="space-y-2 sm:max-w-xs">
              <Label htmlFor="new-password">New password</Label>
              <Input
                id="new-password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                aria-describedby="new-password-hint"
              />
              <p id="new-password-hint" className="text-xs text-muted-foreground">Min. 8 characters</p>
            </div>
            <Button
              className="w-full sm:w-auto"
              pending={savingPassword}
              onClick={handleChangePassword}
              disabled={savingPassword || !newPassword}
              variant="outline"
            >
              Update password
            </Button>
          </CardContent>
        </Card>
      </section>

      {/* Account danger zone */}
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-3 lg:gap-6">
        <h2 className="flex items-center gap-2.5 self-start text-lg font-semibold leading-snug text-destructive lg:pt-6">
          <Shield className="h-5 w-5" aria-hidden="true" />Danger zone
        </h2>
        <Card className="border-destructive/30 lg:col-span-2">
          <CardContent className="pt-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-foreground">Sign out of all devices</p>
                <p className="mt-0.5 text-sm text-muted-foreground">Remove all active sessions</p>
              </div>
              <Button
                variant="outline"
                className="border-destructive/40 text-destructive hover:border-destructive hover:bg-destructive-soft hover:text-destructive"
                onClick={async () => {
                  const { error } = await supabase.auth.signOut({ scope: 'global' });
                  if (error) {
                    toast({ title: 'Could not sign out', description: error.message, variant: 'destructive' });
                    return;
                  }
                  toast({ title: 'Signed out from all devices', variant: 'success' });
                  startRouteProgress();
                  router.push('/login');
                }}
              >
                Sign out all
              </Button>
            </div>
          </CardContent>
        </Card>
      </section>
      </div>
    </PageContainer>
  );
}
