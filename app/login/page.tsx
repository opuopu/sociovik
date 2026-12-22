'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { safeReturnPath } from '@/lib/safe-return-path';
import { useAuth } from '@/lib/auth-context';
import { cleanTotpCode, mfaErrorMessage, needsCodeStep, verifiedTotpFactor } from '@/lib/mfa';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AuthShell } from '@/components/auth/auth-shell';
import { Spinner } from '@/components/ux/spinner';
import { useToast } from '@/hooks/use-toast';
import { Eye, EyeOff } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { refreshAal } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [nextPath, setNextPath] = useState<string | null>(null);
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  // Google sign in comes back here with oauth=1 and keeps its old landing page.
  const viaOauthRef = useRef(false);
  const nextRef = useRef<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const next = safeReturnPath(params.get('next'));
    nextRef.current = next;
    viaOauthRef.current = params.get('oauth') === '1';
    setNextPath(next);
    // Coming back from Google, or sent here by a guard: a session may already exist.
    if (viaOauthRef.current || params.get('step') === 'code') {
      supabase.auth.getSession().then(({ data }) => {
        if (data.session) continueSignedIn();
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const nextQuery = nextPath ? `?next=${encodeURIComponent(nextPath)}` : '';

  /** Asks for the code when two-factor is on, otherwise moves on. */
  const continueSignedIn = async () => {
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) {
      toast({ title: 'Sign in failed', description: 'Could not check two-factor status. Please sign in again.', variant: 'destructive' });
      await supabase.auth.signOut();
      setStep('password');
      return;
    }
    if (needsCodeStep(data)) {
      setCode('');
      setCodeError(null);
      setStep('code');
      return;
    }
    await goAfterSignIn();
  };

  const goAfterSignIn = async () => {
    const next = nextRef.current;
    if (next) {
      router.push(next);
      return;
    }
    if (viaOauthRef.current) {
      router.push('/onboarding');
      return;
    }

    const { data: userData } = await supabase.auth.getUser();
    if (userData.user) {
      const { data: profileData } = await supabase
        .from('users_profile')
        .select('onboarding_completed')
        .eq('id', userData.user.id)
        .maybeSingle();
      if (profileData && !profileData.onboarding_completed) {
        router.push('/onboarding');
      } else {
        router.push('/dashboard');
      }
    } else {
      router.push('/dashboard');
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      setPassword('');
      await continueSignedIn();
    } catch (err: any) {
      toast({ title: 'Sign in failed', description: err.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = cleanTotpCode(code);
    if (!clean) {
      setCodeError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    setVerifying(true);
    setCodeError(null);
    try {
      const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
      if (listError) throw listError;
      const factor = verifiedTotpFactor(factors?.all);
      if (!factor) {
        setCodeError('No authenticator is set up for this account. Please sign in again.');
        return;
      }
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: clean });
      if (error) throw error;
      await refreshAal();
      await goAfterSignIn();
    } catch (err: any) {
      setCode('');
      setCodeError(mfaErrorMessage(err));
    } finally {
      setVerifying(false);
    }
  };

  const handleUseAnotherAccount = async () => {
    await supabase.auth.signOut();
    setCode('');
    setCodeError(null);
    setStep('password');
  };

  const handleGoogleLogin = async () => {
    setGoogleLoading(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        // Back to this page first, so the two-factor step can run before the app opens.
        options: { redirectTo: `${window.location.origin}/login?oauth=1${nextPath ? `&next=${encodeURIComponent(nextPath)}` : ''}` },
      });
      if (error) throw error;
    } catch (err: any) {
      toast({ title: 'Google sign in failed', description: err.message, variant: 'destructive' });
      setGoogleLoading(false);
    }
  };

  if (step === 'code') {
    return (
      <AuthShell
        photo="login"
        title="Two-factor authentication"
        description="Enter the 6-digit code from your authenticator app"
        footer={
          <p>
            Not you?{' '}
            <button type="button" onClick={handleUseAnotherAccount} className="rounded-sm font-semibold text-primary underline-offset-4 hover:underline">
              Use another account
            </button>
          </p>
        }
      >
        <form onSubmit={handleVerifyCode} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="totp-code">Authentication code</Label>
            <InputOTP
              id="totp-code"
              maxLength={6}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              value={code}
              onChange={(value) => { setCode(value.replace(/\D/g, '')); setCodeError(null); }}
              aria-invalid={!!codeError}
              aria-describedby={codeError ? 'totp-error' : undefined}
            >
              <InputOTPGroup>
                {[0, 1, 2, 3, 4, 5].map((i) => <InputOTPSlot key={i} index={i} />)}
              </InputOTPGroup>
            </InputOTP>
            {codeError && <p id="totp-error" role="alert" className="text-sm text-destructive">{codeError}</p>}
          </div>
          <Button type="submit" className="h-11 w-full" disabled={verifying || code.length !== 6}>
            {verifying ? <Spinner className="h-4 w-4 text-current" label="Verifying" /> : 'Verify'}
          </Button>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      photo="login"
      title="Welcome back"
      description="Sign in to your account"
      footer={
        <p>
          Don&apos;t have an account?{' '}
          <Link href={`/signup${nextQuery}`} className="rounded-sm font-semibold text-primary underline-offset-4 hover:underline">Sign up free</Link>
        </p>
      }
    >
      <Button
        variant="outline"
        className="h-11 w-full gap-2.5"
        onClick={handleGoogleLogin}
        disabled={googleLoading}
      >
        {googleLoading ? (
          <Spinner className="h-4 w-4" />
        ) : (
          <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
          </svg>
        )}
        Continue with Google
      </Button>

      <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        or continue with email
        <span className="h-px flex-1 bg-border" />
      </div>

      <form onSubmit={handleEmailLogin} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="username"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-11"
            required
          />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link href="/forgot-password" className="rounded-sm font-semibold text-primary underline-offset-4 hover:underline text-sm">Forgot password?</Link>
          </div>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-11 pr-12"
              required
            />
            <button
              type="button"
              className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <Button type="submit" className="h-11 w-full" disabled={loading}>
          {loading ? <Spinner className="h-4 w-4 text-current" label="Signing in" /> : 'Sign in'}
        </Button>
      </form>
    </AuthShell>
  );
}
