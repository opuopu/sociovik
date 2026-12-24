'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { studioGenerate, TRANSLATE_LANGUAGES } from '@/lib/studio';
import { textModeCost } from '@/supabase/functions/ai-generate/models';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sparkles } from 'lucide-react';

type Mode = 'post' | 'rewrite' | 'translate';

/**
 * Writes, rewrites or translates the post text without leaving Compose, in the chosen language. The result is only
 * put into the editor when the person chooses Insert or Replace.
 */
export function ComposeAiDialog({ currentText, platform, onUse }: {
  currentText: string; platform: string; onUse: (text: string, how: 'insert' | 'replace') => void;
}) {
  const { user, profile, refreshProfile } = useAuth();
  const { workspace } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('post');
  const [prompt, setPrompt] = useState('');
  const [language, setLanguage] = useState('English');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const cost = textModeCost(mode);
  const tokens = profile?.token_bank ?? 0;
  const source = mode === 'post' ? prompt.trim() : currentText.trim();

  const run = async () => {
    if (!user || loading || !source) return;
    if (tokens < cost) { setError(`This needs ${cost} tokens and you have ${tokens}.`); return; }
    setLoading(true);
    setError('');
    const res = await studioGenerate({
      prompt: mode === 'rewrite' ? `${source}${prompt.trim() ? `\n\nHow to change it: ${prompt.trim()}` : ''}` : source,
      targetLanguage: language,
      contentType: mode, platform: platform || 'general', studioType: 'text', userId: user.id, workspaceId: workspace?.id,
    });
    setLoading(false);
    refreshProfile();
    if (!res.success || !res.text) { setError(res.error ?? 'Could not generate. Please try again.'); return; }
    setResult(res.text.trim());
  };

  const use = (how: 'insert' | 'replace') => {
    onUse(result, how);
    setOpen(false);
    setResult('');
    setPrompt('');
  };

  return (
    <>
      <Button type="button" variant="outline" size="sm" className="h-10" onClick={() => setOpen(true)}>
        <Sparkles className="mr-1.5 h-4 w-4" aria-hidden="true" />AI
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Write with AI</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <Tabs value={mode} onValueChange={(v) => { setMode(v as Mode); setResult(''); setError(''); }}>
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="post">New post</TabsTrigger>
                <TabsTrigger value="rewrite" disabled={!currentText.trim()}>Rewrite</TabsTrigger>
                <TabsTrigger value="translate" disabled={!currentText.trim()}>Translate</TabsTrigger>
              </TabsList>
            </Tabs>
            <div>
              <p id="compose-ai-language" className="mb-1.5 text-sm font-semibold text-foreground">
                {mode === 'translate' ? 'Translate my text into' : 'Language'}
              </p>
              <Select value={language} onValueChange={(v) => { setLanguage(v); setResult(''); }}>
                <SelectTrigger className="h-11" aria-labelledby="compose-ai-language"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TRANSLATE_LANGUAGES.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {mode !== 'translate' && (
            <div>
              <label htmlFor="compose-ai-prompt" className="mb-1.5 block text-sm font-semibold text-foreground">
                {mode === 'post' ? 'What is the post about?' : 'How should it change? (optional)'}
              </label>
              <Textarea id="compose-ai-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={2000}
                placeholder={mode === 'post' ? 'For example: our new winter menu, friendly tone' : 'For example: shorter, more formal'}
                className="min-h-[90px] text-sm" />
            </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs tabular-nums text-muted-foreground">Costs {cost} tokens. You have {tokens}.</span>
              <Button type="button" onClick={run} pending={loading} disabled={!source}>{mode === 'translate' ? 'Translate' : 'Generate'}</Button>
            </div>
            {error && <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{error}</p>}
            {result && (
              <div className="space-y-3">
                <p className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-sm text-foreground">{result}</p>
                <div className="grid gap-2 sm:flex sm:justify-end">
                  <Button type="button" variant="outline" onClick={() => use('insert')}>Insert at cursor</Button>
                  <Button type="button" onClick={() => use('replace')}>Replace text</Button>
                </div>
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              More tools in the <Link href="/dashboard/generate" className="font-medium text-primary underline">AI studio</Link>. Your text here is saved in this browser.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
