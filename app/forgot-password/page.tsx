'use client';

import { useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { resetRequestNotSent } from '@/lib/password-recovery';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AuthShell } from '@/components/auth/auth-shell';
import { Spinner } from '@/components/ux/spinner';
import { useToast } from '@/hooks/use-toast';
import { CheckCircle, ArrowLeft } from 'lucide-react';

export default function ForgotPasswordPage() {
  const { toast } = useToast();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;
    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (resetRequestNotSent(error)) {
        throw new Error('The request could not be sent. Check your connection and try again.');
      }
      // The same answer for every email, so this page does not show which accounts exist.
      setSent(true);
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      footer={!sent && (
        <Link href="/login" className="inline-flex items-center gap-1.5 rounded-sm font-semibold text-primary underline-offset-4 hover:underline text-sm">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to sign in
        </Link>
      )}
    >
      {sent ? (
        <div className="text-center">
          <div className="mx-auto mb-5 flex h-14 w-14 animate-scale-in items-center justify-center rounded-full bg-success-soft">
            <CheckCircle className="h-7 w-7 text-success" aria-hidden="true" />
          </div>
          <h1 className="mb-2 text-2xl font-bold text-foreground">Check your email</h1>
          <p className="mb-6 text-sm leading-relaxed text-muted-foreground">
            If an account exists for <strong className="break-all text-foreground">{email}</strong>, we sent a reset link to it. If nothing arrives in a few minutes, check your spam folder and try again.
          </p>
          <Link href="/login" className="inline-flex items-center gap-1.5 rounded-sm font-semibold text-primary underline-offset-4 hover:underline text-sm">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to sign in
          </Link>
        </div>
      ) : (
        <>
          <div className="mb-6">
            <h1 className="mb-2 text-2xl font-bold text-foreground">Reset your password</h1>
            <p className="text-sm leading-relaxed text-muted-foreground">Enter your email and we&apos;ll send you a reset link.</p>
          </div>
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="email">Email address</Label>
              <Input
                id="email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-11"
                required
              />
            </div>
            <Button type="submit" className="h-11 w-full" disabled={loading}>
              {loading ? <Spinner className="h-4 w-4 text-current" label="Sending reset link" /> : 'Send reset link'}
            </Button>
          </form>
        </>
      )}
    </AuthShell>
  );
}
