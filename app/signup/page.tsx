'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { safeReturnPath } from '@/lib/safe-return-path';
import { isPaidPlan, PLAN_NAMES, TRIAL_NOTE, type PaidPlan } from '@/lib/pricing';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AuthShell } from '@/components/auth/auth-shell';
import { Spinner } from '@/components/ux/spinner';
import { useToast } from '@/hooks/use-toast';
import { Eye, EyeOff, CheckCircle } from 'lucide-react';

export default function SignupPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [nextPath, setNextPath] = useState<string | null>(null);
  // Plan picked on the pricing page; the trial uses its limits. The server falls back to Essential.
  const [trialPlan, setTrialPlan] = useState<PaidPlan | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setNextPath(safeReturnPath(params.get('next')));
    const plan = params.get('plan');
    setTrialPlan(isPaidPlan(plan) ? plan : null);
  }, []);

  const nextQuery = nextPath ? `?next=${encodeURIComponent(nextPath)}` : '';
  const [success, setSuccess] = useState(false);

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName || !email || !password) return;
    if (password.length < 8) {
      toast({ title: 'Password too short', description: 'Password must be at least 8 characters.', variant: 'destructive' });
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName, ...(trialPlan ? { trial_plan: trialPlan } : {}) },
          ...(nextPath ? { emailRedirectTo: `${window.location.origin}${nextPath}` } : {}),
        },
      });
      if (error) throw error;
      if (data.session && nextPath) {
        router.push(nextPath);
        return;
      }
      setSuccess(true);
    } catch (err: any) {
      toast({ title: 'Sign up failed', description: err.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setGoogleLoading(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}${nextPath ?? '/onboarding'}` },
      });
      if (error) throw error;
    } catch (err: any) {
      toast({ title: 'Google sign in failed', description: err.message, variant: 'destructive' });
      setGoogleLoading(false);
    }
  };

  if (success) {
    return (
      <AuthShell>
        <div className="text-center">
          <div className="mx-auto mb-5 flex h-14 w-14 animate-scale-in items-center justify-center rounded-full bg-success-soft">
            <CheckCircle className="h-7 w-7 text-success" aria-hidden="true" />
          </div>
          <h1 className="mb-2 text-2xl font-bold text-foreground">Account created</h1>
          <p className="mb-6 text-sm leading-relaxed text-muted-foreground">We sent a verification link to <strong className="break-all text-foreground">{email}</strong>. Check your inbox and click the link to verify your account.</p>
          <Link href={`/login${nextQuery}`} className="rounded-sm font-semibold text-primary underline-offset-4 hover:underline text-sm">
            Back to sign in
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      photo="signup"
      title="Create your account"
      description={trialPlan ? `Try ${PLAN_NAMES[trialPlan]} free for 14 days. No credit card required.` : TRIAL_NOTE}
      footer={
        <p>
          Already have an account?{' '}
          <Link href={`/login${nextQuery}`} className="rounded-sm font-semibold text-primary underline-offset-4 hover:underline">Sign in</Link>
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
        or sign up with email
        <span className="h-px flex-1 bg-border" />
      </div>

      <form onSubmit={handleSignup} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="name">Full name</Label>
          <Input
            id="name"
            type="text"
            autoComplete="name"
            placeholder="Your name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="h-11"
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-11"
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Min. 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-11 pr-12"
              required
              minLength={8}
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
          {loading ? <Spinner className="h-4 w-4 text-current" label="Creating account" /> : 'Create account'}
        </Button>
      </form>

      <p className="mt-5 text-center text-xs leading-relaxed text-muted-foreground">
        By signing up, you agree to our{' '}
        <Link href="/terms" target="_blank" rel="noopener" className="rounded-sm font-semibold text-primary underline-offset-4 hover:underline">
          Terms<span className="sr-only"> (opens in a new tab)</span>
        </Link> and{' '}
        <Link href="/privacy" target="_blank" rel="noopener" className="rounded-sm font-semibold text-primary underline-offset-4 hover:underline">
          Privacy Policy<span className="sr-only"> (opens in a new tab)</span>
        </Link>
      </p>
    </AuthShell>
  );
}
