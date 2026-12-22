'use client';

import Link from 'next/link';
import { Clock, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { usePlanAccess } from '@/lib/use-plan-access';
import { LOCKED_TEXT, LOCKED_TITLE, planDisplayName, trialDaysText } from '@/lib/pricing';
import { PAGE_WIDTH } from '@/components/ux/page-container';

/**
 * Strip at the top of the dashboard: days left in the free trial, or the locked state (ADR-014).
 * Paid users and team members working under a paid owner see nothing.
 */
export function PlanAccessBanner() {
  const access = usePlanAccess();
  if (!access || (access.state !== 'trial' && access.state !== 'locked')) return null;
  const locked = access.state === 'locked';

  return (
    <div
      role={locked ? 'alert' : 'status'}
      className={cn(
        'border-b border-border [.page-scroller:has([data-full-bleed])_&]:hidden',
        locked ? 'bg-warning-soft' : 'bg-info-soft'
      )}
    >
      <div className={cn(PAGE_WIDTH, 'flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between')}>
        <div className="flex items-start gap-3 text-sm">
          {locked ? (
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          ) : (
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden="true" />
          )}
          <p className="leading-relaxed text-foreground">
            {locked ? (
              <>
                <span className="font-semibold">{LOCKED_TITLE}.</span>{' '}
                <span className="text-muted-foreground">{LOCKED_TEXT}</span>
              </>
            ) : (
              <>
                <span className="font-semibold">Free trial: {trialDaysText(access.trialDaysLeft)}.</span>{' '}
                <span className="text-muted-foreground">
                  You are trying the {planDisplayName(access.plan)} plan. Choose a plan to keep publishing after the trial.
                </span>
              </>
            )}
          </p>
        </div>
        <Button asChild size="sm" variant={locked ? 'default' : 'outline'} className="shrink-0 self-start sm:self-auto">
          <Link href="/billing">Choose a plan</Link>
        </Button>
      </div>
    </div>
  );
}
