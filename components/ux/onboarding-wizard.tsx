'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Check, Loader2, ChevronRight, Zap, Globe, Sparkles, Calendar, Users } from 'lucide-react';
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
      <div className="min-h-screen bg-gray-50 flex items-center justify-center" role="status" aria-label="Loading">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-lg">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 font-bold text-xl text-blue-600 mb-2">
            <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
              <Zap className="w-5 h-5 text-white" />
            </div>
            SocioVik
          </div>
        </div>

        <Card className="border-gray-100 shadow-sm">
          <CardContent className="p-8">
            <div className="flex items-center justify-center gap-2 mb-8" role="progressbar" aria-valuenow={stepIndex + 1} aria-valuemax={STEPS.length} aria-label="Onboarding progress">
              {STEPS.map((_, i) => (
                <div
                  key={i}
                  className={`h-1.5 rounded-full transition-all ${
                    i <= stepIndex ? 'bg-blue-600 w-8' : 'bg-gray-200 w-4'
                  }`}
                />
              ))}
            </div>

            <div className="text-center mb-6">
              <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center mx-auto mb-4">
                <currentStep.icon className="w-6 h-6 text-blue-600" aria-hidden="true" />
              </div>
              <h2 className="text-xl font-bold text-gray-900 mb-2">{currentStep.title}</h2>
              <p className="text-sm text-gray-500">{currentStep.description}</p>
            </div>

            {stepHasOptions && (
              <div className="space-y-2 mb-6">
                {currentStep.options.map((opt: any) => {
                  const selected = answers[currentStep.id]?.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      onClick={() => toggleOption(currentStep.id, opt.value)}
                      className={`w-full flex items-center gap-3 p-3 rounded-xl border text-left transition-all ${
                        selected
                          ? 'border-blue-300 bg-blue-50'
                          : 'border-gray-100 bg-white hover:border-gray-200'
                      }`}
                      aria-pressed={selected}
                    >
                      <div className={`w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 ${
                        selected ? 'bg-blue-600 border-blue-600' : 'border-gray-300'
                      }`}>
                        {selected && <Check className="w-3 h-3 text-white" />}
                      </div>
                      <span className="text-sm font-medium text-gray-700">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between gap-3">
              <button
                onClick={() => finish(true)}
                disabled={saving}
                className="text-xs text-gray-400 hover:text-gray-600 transition-colors"
              >
                Skip for now
              </button>
              <Button
                onClick={handleNext}
                disabled={!canProceed || saving}
                className="bg-blue-600 hover:bg-blue-700 text-white"
              >
                {isLastStep ? (saving ? 'Setting up...' : 'Get started') : 'Continue'}
                {!isLastStep && <ChevronRight className="w-4 h-4 ml-1" />}
              </Button>
            </div>
          </CardContent>
        </Card>

        <p className="text-center text-xs text-gray-400 mt-4">
          Step {stepIndex + 1} of {STEPS.length}
        </p>
      </div>
    </div>
  );
}
