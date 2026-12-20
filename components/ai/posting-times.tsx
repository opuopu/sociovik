'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Clock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { MIN_POSTS, suggestTimes, type ScheduleSuggestion } from '@/lib/schedule-suggestions';

export function PostingTimes({ userId, workspaceId, platform, platformLabel }: {
  userId: string;
  workspaceId?: string;
  platform: string;
  platformLabel: string;
}) {
  const [result, setResult] = useState<ScheduleSuggestion | null>(null);
  const [error, setError] = useState('');
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    setError('');
    (async () => {
      let query = supabase.from('publishing_posts').select('published_at')
        .eq('user_id', userId)
        .eq('status', 'published')
        .not('published_at', 'is', null)
        .order('published_at', { ascending: false })
        .limit(500);
      if (workspaceId) query = query.or(`workspace_id.eq.${workspaceId},workspace_id.is.null`);
      if (platform !== 'general') query = query.eq('platform', platform);
      const { data, error: loadError } = await query;
      if (cancelled) return;
      if (loadError) setError(loadError.message);
      else setResult(suggestTimes((data ?? []).map((row: { published_at: string }) => row.published_at), timeZone));
    })();
    return () => { cancelled = true; };
  }, [userId, workspaceId, platform, timeZone]);

  const scope = platform === 'general' ? 'all platforms' : platformLabel;

  return (
    <div className="rounded-xl bg-muted p-4">
      <p className="text-sm font-semibold text-foreground flex items-center gap-2"><Clock className="w-4 h-4" aria-hidden="true" />Your usual posting times</p>
      {error ? (
        <p role="alert" className="text-xs text-destructive mt-2">Could not read your past posts: {error}</p>
      ) : !result ? (
        <p className="text-xs text-muted-foreground mt-2">Reading your past posts...</p>
      ) : result.status === 'not_enough' ? (
        <p className="text-xs text-muted-foreground mt-2">
          Not enough posts yet. You have {result.total} published on {scope}; suggestions need at least {MIN_POSTS}.
        </p>
      ) : result.status === 'no_pattern' ? (
        <p className="text-xs text-muted-foreground mt-2">No regular time yet. Your {result.total} posts on {scope} were all published at different times.</p>
      ) : (
        <>
          <ul className="mt-2 space-y-1">
            {result.slots.map((slot) => (
              <li key={slot.next.getTime()} className="text-sm text-foreground">
                {slot.next.toLocaleString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                <span className="text-xs text-muted-foreground"> · {slot.count} of your {result.total} posts went out in this hour</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground mt-2">
            Based only on when you published before on {scope} ({timeZone}), not on reach or engagement.{' '}
            <Link href="/dashboard/publish/compose" className="font-semibold text-primary hover:underline">Open the composer</Link>
          </p>
        </>
      )}
    </div>
  );
}
