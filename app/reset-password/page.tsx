'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { recoveryLinkToken, supabase } from '@/lib/supabase';
import { isRecoverySession } from '@/lib/password-recovery';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AuthShell } from '@/components/auth/auth-shell';
import { Spinner } from '@/components/ux/spinner';
import { AlertCircle, CheckCircle } from 'lucide-react';

const MIN_LENGTH = 8;

type Stage = 'checking' | 'expired' | 'form' | 'done';

export default function ResetPasswordPage() {
  const [stage, setStage] = useState<Stage>('checking');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [signedOutEverywhere, setSignedOutEverywhere] = useState(true);

  const hasRecoverySession = async () => {
    const { data } = await supabase.auth.getSession();
    return isRecoverySession(recoveryLinkToken, data.session?.access_token);
  };

  useEffect(() => {
    let active = true;
    hasRecoverySession()
      .catch(() => false)
      .then((ok) => { if (active) setStage(ok ? 'form' : 'expired'); });
    return () => { active = false; };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < MIN_LENGTH) {
      setError(`Password must be at least ${MIN_LENGTH} characters.`);
      return;
    }
    if (password !== confirmation) {
      setError('The two passwords are not the same.');
      return;
    }
    setSaving(true);
    try {
      // Another tab may have signed in as someone else since this page opened.
      if (!(await hasRecoverySession())) {
        setStage('expired');
        return;
      }
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      // Ends every session of this account, so the new password is needed everywhere.
      const { error: signOutError } = await supabase.auth.signOut();
      setSignedOutEverywhere(!signOutError);
      setStage('done');
    } catch (err: any) {
      setError(err?.message ?? 'The password could not be changed. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AuthShell>
      {stage === 'checking' && (
        <div className="flex justify-center py-8" role="status" aria-label="Checking your reset link">
          <Spinner className="h-6 w-6" />
        </div>
      )}

      {stage === 'expired' && (
        <div className="text-center">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-warning-soft">
            <AlertCircle className="h-7 w-7 text-warning" aria-hidden="true" />
          </div>
          <h1 className="mb-2 text-2xl font-bold text-foreground">This reset link does not work</h1>
          <p className="mb-6 text-sm leading-relaxed text-muted-foreground">
            It has expired or was already used. Request a new link and open it from your email.
          </p>
          <Button asChild className="h-11 w-full">
            <Link href="/forgot-password">Request a new link</Link>
          </Button>
          <Link href="/login" className="mt-5 inline-block rounded-sm font-semibold text-primary underline-offset-4 hover:underline text-sm">
            Back to sign in
          </Link>
        </div>
      )}

      {stage === 'form' && (
        <>
          <h1 className="mb-2 text-2xl font-bold text-foreground">Choose a new password</h1>
          <p className="mb-6 text-sm leading-relaxed text-muted-foreground">You will sign in again with it afterwards.</p>
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="password">New password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-11"
                required
              />
              <p className="text-xs text-muted-foreground">At least {MIN_LENGTH} characters.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirmation">Repeat new password</Label>
              <Input
                id="confirmation"
                type="password"
                autoComplete="new-password"
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                className="h-11"
                required
              />
            </div>
            {error && <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{error}</p>}
            <Button type="submit" className="h-11 w-full" disabled={saving}>
              {saving ? <Spinner className="h-4 w-4 text-current" label="Saving new password" /> : 'Save new password'}
            </Button>
          </form>
        </>
      )}

      {stage === 'done' && (
        <div className="text-center">
          <div className="mx-auto mb-5 flex h-14 w-14 animate-scale-in items-center justify-center rounded-full bg-success-soft">
            <CheckCircle className="h-7 w-7 text-success" aria-hidden="true" />
          </div>
          <h1 className="mb-2 text-2xl font-bold text-foreground">Password changed</h1>
          <p className="mb-6 text-sm leading-relaxed text-muted-foreground">
            {signedOutEverywhere
              ? 'Sign in with your new password.'
              : 'Your new password is saved, but your open sessions could not be ended. Sign out on this and your other devices, then sign in again.'}
          </p>
          <Button asChild className="h-11 w-full">
            <Link href="/login">Sign in</Link>
          </Button>
        </div>
      )}
    </AuthShell>
  );
}
