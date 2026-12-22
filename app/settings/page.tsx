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
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { cleanTotpCode, mfaErrorMessage, qrImageSrc, unverifiedTotpFactors, verifiedTotpFactor } from '@/lib/mfa';
import { LocalisationSection } from '@/components/settings/localisation-section';
import { NotificationsLink } from '@/components/settings/notifications-link';
import { AiToolsLink } from '@/components/settings/ai-tools-link';
import { User, Lock, Shield, ShieldCheck } from 'lucide-react';

function CodeInput({ id, value, onChange, describedBy }: { id: string; value: string; onChange: (v: string) => void; describedBy?: string }) {
  return (
    <InputOTP
      id={id}
      maxLength={6}
      inputMode="numeric"
      autoComplete="one-time-code"
      value={value}
      onChange={(v) => onChange(v.replace(/\D/g, ''))}
      aria-describedby={describedBy}
    >
      <InputOTPGroup>
        {[0, 1, 2, 3, 4, 5].map((i) => <InputOTPSlot key={i} index={i} />)}
      </InputOTPGroup>
    </InputOTP>
  );
}

type Enrollment = { factorId: string; qr: string; secret: string };

function TwoFactorSection() {
  const { user, refreshAal } = useAuth();
  const { toast } = useToast();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [disabling, setDisabling] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadFactors = async () => {
    const { data, error: listError } = await supabase.auth.mfa.listFactors();
    if (listError) throw listError;
    return data.all;
  };

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    loadFactors()
      .then((all) => { if (!cancelled) setFactorId(verifiedTotpFactor(all)?.id ?? null); })
      .catch(() => { if (!cancelled) setError('Could not read your two-factor status. Reload the page to try again.'); })
      .finally(() => { if (!cancelled) setChecking(false); });
    return () => { cancelled = true; };
  }, [user?.id]);

  const reset = () => { setCode(''); setError(null); };

  const startEnroll = async () => {
    setBusy(true);
    reset();
    try {
      // Setups that were never finished would block a new one.
      for (const stale of unverifiedTotpFactors(await loadFactors())) {
        await supabase.auth.mfa.unenroll({ factorId: stale.id });
      }
      const { data, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}`,
      });
      if (enrollError) throw enrollError;
      setEnrollment({ factorId: data.id, qr: qrImageSrc(data.totp.qr_code), secret: data.totp.secret });
    } catch (err: any) {
      setError(mfaErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const cancelEnroll = async () => {
    const pending = enrollment;
    setEnrollment(null);
    reset();
    if (pending) await supabase.auth.mfa.unenroll({ factorId: pending.factorId });
  };

  const confirmEnroll = async () => {
    if (!enrollment) return;
    const clean = cleanTotpCode(code);
    if (!clean) { setError('Enter the 6-digit code from your authenticator app.'); return; }
    setBusy(true);
    setError(null);
    try {
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId: enrollment.factorId, code: clean });
      if (verifyError) throw verifyError;
      setFactorId(enrollment.factorId);
      setEnrollment(null);
      setCode('');
      await refreshAal();
      toast({ title: 'Two-factor authentication is on', variant: 'success' });
    } catch (err: any) {
      setCode('');
      setError(mfaErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const confirmDisable = async () => {
    if (!factorId) return;
    const clean = cleanTotpCode(code);
    if (!clean) { setError('Enter the 6-digit code from your authenticator app.'); return; }
    setBusy(true);
    setError(null);
    try {
      // A fresh code proves the user still holds the device before the factor is removed.
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: clean });
      if (verifyError) throw verifyError;
      const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId });
      if (unenrollError) throw unenrollError;
      await supabase.auth.refreshSession();
      await refreshAal();
      setFactorId(null);
      setDisabling(false);
      setCode('');
      toast({ title: 'Two-factor authentication is off', variant: 'success' });
    } catch (err: any) {
      setCode('');
      setError(mfaErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="two-factor" className="grid scroll-mt-20 grid-cols-1 gap-3 lg:grid-cols-3 lg:gap-6">
      <h2 className="flex items-center gap-2.5 self-start text-lg font-semibold leading-snug lg:pt-6">
        <ShieldCheck className="h-5 w-5 text-muted-foreground" aria-hidden="true" />Two-factor authentication
      </h2>
      <Card className="lg:col-span-2">
        <CardContent className="space-y-4 pt-6">
          {checking ? (
            <p className="text-sm text-muted-foreground">Checking…</p>
          ) : enrollment ? (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Scan this QR code with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password and similar), then enter the 6-digit code it shows.
              </p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={enrollment.qr} alt="QR code for your authenticator app" className="h-44 w-44 rounded-lg border border-border bg-white p-2" />
              <div className="space-y-1">
                <Label htmlFor="totp-secret">Can&apos;t scan? Enter this key instead</Label>
                <Input id="totp-secret" readOnly value={enrollment.secret} className="font-mono sm:max-w-sm" onFocus={(e) => e.currentTarget.select()} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="totp-enroll-code">Code from the app</Label>
                <CodeInput id="totp-enroll-code" value={code} onChange={(v) => { setCode(v); setError(null); }} describedBy={error ? 'totp-settings-error' : undefined} />
              </div>
              {error && <p id="totp-settings-error" role="alert" className="text-sm text-destructive">{error}</p>}
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button pending={busy} disabled={busy || code.length !== 6} onClick={confirmEnroll}>Verify and turn on</Button>
                <Button variant="outline" disabled={busy} onClick={cancelEnroll}>Cancel</Button>
              </div>
            </div>
          ) : factorId ? (
            <div className="space-y-4">
              <div>
                <p className="text-sm font-semibold text-foreground">On</p>
                <p className="mt-0.5 text-sm text-muted-foreground">You enter a code from your authenticator app each time you sign in.</p>
              </div>
              {disabling ? (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="totp-disable-code">Enter a current code to turn it off</Label>
                    <CodeInput id="totp-disable-code" value={code} onChange={(v) => { setCode(v); setError(null); }} describedBy={error ? 'totp-settings-error' : undefined} />
                  </div>
                  {error && <p id="totp-settings-error" role="alert" className="text-sm text-destructive">{error}</p>}
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button variant="outline" className="border-destructive/40 text-destructive hover:border-destructive hover:bg-destructive-soft hover:text-destructive" pending={busy} disabled={busy || code.length !== 6} onClick={confirmDisable}>Turn off</Button>
                    <Button variant="ghost" disabled={busy} onClick={() => { setDisabling(false); reset(); }}>Cancel</Button>
                  </div>
                </>
              ) : (
                <Button variant="outline" className="w-full sm:w-auto" onClick={() => { reset(); setDisabling(true); }}>Turn off two-factor</Button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <p className="text-sm font-semibold text-foreground">Off</p>
                <p className="mt-0.5 text-sm text-muted-foreground">Add a second step to sign in with a code from an authenticator app.</p>
              </div>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <Button className="w-full sm:w-auto" pending={busy} disabled={busy} onClick={startEnroll}>Turn on two-factor</Button>
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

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

      <LocalisationSection />
      <NotificationsLink />
      <AiToolsLink />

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

      <TwoFactorSection />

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
