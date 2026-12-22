'use client';

import { useCallback, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { useToast } from '@/hooks/use-toast';
import { studioGenerate, type StudioGenerateResult } from '@/lib/studio';
import { textModeCost } from '@/supabase/functions/ai-generate/models';

export type AssistMode = 'reply_suggestion' | 'review_reply' | 'report_summary';

export const assistCost = (mode: AssistMode) => textModeCost(mode);

interface RunInput { prompt: string; platform?: string; context?: string; rating?: number }

/** Runs one text assist request. Shows failures as toasts and returns null on any failure. */
export function useAiAssist(mode: AssistMode) {
  const { user, profile, refreshProfile } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const cost = assistCost(mode);
  const tokenBank = profile?.token_bank ?? 0;

  const run = useCallback(async (input: RunInput): Promise<StudioGenerateResult | null> => {
    if (!user || loading) return null;
    if (tokenBank < cost) {
      toast({ title: 'Not enough tokens', description: `This needs ${cost} tokens and you have ${tokenBank}.`, variant: 'destructive' });
      return null;
    }
    setLoading(true);
    try {
      const res = await studioGenerate({
        prompt: input.prompt, contentType: mode, platform: input.platform ?? 'general', studioType: 'text',
        userId: user.id, workspaceId: workspace?.id, context: input.context, rating: input.rating,
      });
      refreshProfile();
      if (!res.success) {
        toast({ title: res.code === 'INSUFFICIENT_TOKENS' ? 'Not enough tokens' : res.code === 'PLAN_REQUIRED' ? 'Choose a plan to use AI' : 'Could not generate', description: res.error ?? 'Please try again.', variant: 'destructive' });
        return null;
      }
      return res;
    } finally {
      setLoading(false);
    }
  }, [user, loading, tokenBank, cost, mode, workspace?.id, toast, refreshProfile]);

  return { run, loading, cost, tokenBank };
}
