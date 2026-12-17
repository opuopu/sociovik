'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { recoveryLinkToken, supabase } from '@/lib/supabase';
import { isRecoverySession } from '@/lib/password-recovery';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AlertCircle, CheckCircle, Loader2, Zap } from 'lucide-react';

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
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <Link href="/" className="inline-flex items-center gap-2 font-bold text-xl text-blue-600">
            <div className="w-9 h-9 bg-blue-600 rounded-xl flex items-center justify-center">
              <Zap className="w-5 h-5 text-white" />
            </div>
            SocioVik
          </Link>
        </div>

        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
          {stage === 'checking' && (
            <div className="flex justify-center py-8" role="status" aria-label="Checking your reset link">
              <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
            </div>
          )}

          {stage === 'expired' && (
            <div className="text-center py-4">
              <AlertCircle className="w-10 h-10 text-amber-500 mx-auto mb-4" />
              <h1 className="text-xl font-bold text-gray-900 mb-2">This reset link does not work</h1>
              <p className="text-gray-500 text-sm mb-6">
                It has expired or was already used. Request a new link and open it from your email.
              </p>
              <Button asChild className="w-full h-10 bg-blue-600 hover:bg-blue-700 text-white">
                <Link href="/forgot-password">Request a new link</Link>
              </Button>
              <Link href="/login" className="inline-block mt-4 text-blue-600 hover:underline text-sm font-medium">
                Back to sign in
              </Link>
            </div>
          )}

          {stage === 'form' && (
            <>
              <h1 className="text-2xl font-bold text-gray-900 mb-1">Choose a new password</h1>
              <p className="text-gray-500 text-sm mb-6">You will sign in again with it afterwards.</p>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <Label htmlFor="password" className="text-sm font-medium text-gray-700">New password</Label>
                  <Input
                    id="password"
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1 h-10"
                    required
                  />
                  <p className="text-xs text-gray-400 mt-1">At least {MIN_LENGTH} characters.</p>
                </div>
                <div>
                  <Label htmlFor="confirmation" className="text-sm font-medium text-gray-700">Repeat new password</Label>
                  <Input
                    id="confirmation"
                    type="password"
                    autoComplete="new-password"
                    value={confirmation}
                    onChange={(e) => setConfirmation(e.target.value)}
                    className="mt-1 h-10"
                    required
                  />
                </div>
                {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
                <Button type="submit" className="w-full h-10 bg-blue-600 hover:bg-blue-700 text-white" disabled={saving}>
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Save new password'}
                </Button>
              </form>
            </>
          )}

          {stage === 'done' && (
            <div className="text-center py-4">
              <CheckCircle className="w-10 h-10 text-green-600 mx-auto mb-4" />
              <h1 className="text-xl font-bold text-gray-900 mb-2">Password changed</h1>
              <p className="text-gray-500 text-sm mb-6">
                {signedOutEverywhere
                  ? 'Sign in with your new password.'
                  : 'Your new password is saved, but your open sessions could not be ended. Sign out on this and your other devices, then sign in again.'}
              </p>
              <Button asChild className="w-full h-10 bg-blue-600 hover:bg-blue-700 text-white">
                <Link href="/login">Sign in</Link>
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
