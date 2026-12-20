'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Logo } from '@/components/ux/logo';
import { Spinner } from '@/components/ux/spinner';
import { startRouteProgress } from '@/components/ux/route-progress';
import { cn } from '@/lib/utils';
import { Check, ChevronRight, Zap, Globe, Sparkles, Calendar, Users } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { logger } from '@/lib/logger';

const STEPS = [
  {
    id: 'welcome',
    title: 'Welcome to SocioVik',
    description: 'Let us set up your workspace in a few quick steps.',
    icon: Zap,
  },
  {
    id: 'role',
    title: 'How will you use SocioVik?',
    description: 'Tell us about your role so we can tailor your experience.',
    icon: Users,
    options: [
      { value: 'agency', label: 'Agency / Marketing Team', icon: Users },
      { value: 'creator', label: 'Content Creator', icon: Sparkles },
      { value: 'business', label: 'Business Owner', icon: Globe },
    ],
  },
  {
    id: 'platforms',
    title: 'Connect your platforms',
    description: 'Which social media platforms will you manage?',
    icon: Globe,
    options: [
      { value: 'twitter', label: 'Twitter / X' },
      { value: 'instagram', label: 'Instagram' },
      { value: 'linkedin', label: 'LinkedIn' },
      { value: 'facebook', label: 'Facebook' },
      { value: 'youtube', label: 'YouTube' },
      { value: 'tiktok', label: 'TikTok' },
    ],
  },
  {
    id: 'goals',
    title: 'What are your goals?',
    description: 'Select your primary objectives.',
    icon: Calendar,
    options: [
      { value: 'content', label: 'Create content faster' },
      { value: 'schedule', label: 'Schedule posts in advance' },
      { value: 'analytics', label: 'Track performance' },
      { value: 'automation', label: 'Automate workflows' },
    ],
  },
  {
    id: 'done',
    title: 'You are all set!',
    description: 'Your workspace is ready. Let us start creating amazing content.',
    icon: Sparkles,
  },
] as const;

export function OnboardingWizard() {
  const { user, loading } = useAuth();
  const userId = user?.id;
  const { toast } = useToast();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string[]>>({
    role: [],
    platforms: [],
    goals: [],
  });
  const [saving, setSaving] = useState(false);

  // Google sign-in always returns here, so people who already finished go straight on.
  useEffect(() => {
    if (loading) return;
    if (!userId) {
      router.replace('/login');
      return;
    }
    let active = true;
    supabase
      .from('users_profile')
      .select('onboarding_completed')
      .eq('id', userId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) logger.error('OnboardingWizard', 'Failed to read onboarding state', error.message);
        // These steps are optional, so a failed read must not hold anyone back.
        if (error || data?.onboarding_completed) router.replace('/dashboard');
        else setReady(true);
      });
    return () => { active = false; };
  }, [loading, userId, router]);

  const currentStep = STEPS[stepIndex];
  const isLastStep = stepIndex === STEPS.length - 1;

  const toggleOption = (stepId: string, value: string) => {
    setAnswers((prev) => {
      const current = prev[stepId] ?? [];
      return {
        ...prev,
        [stepId]: current.includes(value)
          ? current.filter((v) => v !== value)
          : [...current, value],
      };
    });
  };

  /** Returns an error message when the state was not saved. */
  const saveCompleted = async (): Promise<string | null> => {
    if (!userId) return 'You are signed out.';
    const { data, error } = await supabase
      .from('users_profile')
      .update({ onboarding_completed: true })
      .eq('id', userId)
      .select('id');
    if (error) return error.message;
    return data?.length ? null : 'Your profile was not found.';
  };

  const finish = async (skipped: boolean) => {
    setSaving(true);
    try {
      const problem = await saveCompleted();
      if (problem) {
        logger.error('OnboardingWizard', 'Failed to save onboarding state', problem);
        if (!skipped) {
          toast({
            title: 'Your setup could not be saved',
            description: 'Try again, or choose "Skip for now" to continue.',
            variant: 'destructive',
          });
          return;
        }
      }
      startRouteProgress();
      router.replace('/dashboard');
    } finally {
      setSaving(false);
    }
  };

  const handleNext = () => {
    if (isLastStep) finish(false);
    else setStepIndex((i) => Math.min(i + 1, STEPS.length - 1));
  };

  const stepHasOptions = 'options' in currentStep && currentStep.options;
  const stepId = currentStep.id as string;
  const canProceed = !stepHasOptions || (answers[stepId]?.length ?? 0) > 0 || stepId === 'welcome' || stepId === 'done';

  if (!ready) {
    return (
      <div className="min-h-screen bg-muted flex items-center justify-center" role="status" aria-label="Loading">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-muted flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-lg">
        <div className="mb-8 flex justify-center">
          <Logo size="lg" />
        </div>

        <Card className="animate-scale-in">
          <CardContent className="p-6 sm:p-8">
            <div className="flex items-center justify-center gap-2 mb-8" role="progressbar" aria-valuemin={1} aria-valuenow={stepIndex + 1} aria-valuemax={STEPS.length} aria-label="Onboarding progress">
              {STEPS.map((_, i) => (
                <div
                  key={i}
                  className={cn(
                    'h-1.5 w-8 rounded-full transition-colors duration-300',
                    i <= stepIndex ? 'bg-primary' : 'bg-border'
                  )}
                />
              ))}
            </div>

            <div key={stepId} className="mb-6 text-center animate-fade-up">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-accent">
                <currentStep.icon className="h-6 w-6 text-accent-foreground" aria-hidden="true" />
              </div>
              <h1 className="mb-2 text-2xl font-bold text-foreground">{currentStep.title}</h1>
              <p className="text-sm leading-relaxed text-muted-foreground">{currentStep.description}</p>
            </div>

            {stepHasOptions && (
              <div key={`${stepId}-options`} className="stagger mb-6 space-y-2">
                {currentStep.options.map((opt: any) => {
                  const selected = answers[currentStep.id]?.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      onClick={() => toggleOption(currentStep.id, opt.value)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-lg border p-3.5 text-left transition-colors',
                        selected
                          ? 'border-primary bg-primary/5'
                          : 'border-border bg-card hover:border-muted-foreground/50'
                      )}
                      aria-pressed={selected}
                    >
                      <div
                        className={cn(
                          'flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border transition-colors',
                          selected ? 'border-primary bg-primary' : 'border-muted-foreground/70'
                        )}
                      >
                        {selected && <Check className="h-3.5 w-3.5 animate-pop text-primary-foreground" />}
                      </div>
                      <span className="text-sm font-medium text-foreground">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between gap-3">
              <button
                onClick={() => finish(true)}
                disabled={saving}
                className="min-h-10 rounded-md px-2 -ml-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
              >
                Skip for now
              </button>
              <Button
                pending={saving && isLastStep}
                onClick={handleNext}
                disabled={!canProceed || saving}
              >
                {isLastStep ? 'Get started' : 'Continue'}
                {!isLastStep && <ChevronRight className="w-4 h-4 ml-1" />}
              </Button>
            </div>
          </CardContent>
        </Card>

        <p className="mt-4 text-center text-xs text-muted-foreground">
          Step {stepIndex + 1} of {STEPS.length}
        </p>
      </div>
    </div>
  );
}
