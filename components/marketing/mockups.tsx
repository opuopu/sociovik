import * as React from 'react';
import { CalendarClock, Check, Mail, Sparkles, Star } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PlatformMark, type PlatformKey } from './platforms';

/*
 * Small illustrations of real screens. They follow one sample post from the first
 * prompt to the review request. All are decorative: the text beside them says the same.
 */

const CAPTION = 'Weekend brunch is back. Fresh bakes, good coffee and a table by the window.';

/** Place in a sequence, which plays when the surrounding Reveal is shown. */
const order = (i: number) => ({ '--i': i }) as React.CSSProperties;

function Panel({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div aria-hidden="true" className={cn('select-none rounded-xl bg-card text-left text-card-foreground shadow-float', className)}>
      {children}
    </div>
  );
}

/** The picture in the sample post: a brunch table seen from above. */
export function BrunchArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className={cn('block', className)}>
      <rect width="200" height="150" className="fill-brand" />
      <path d="M0 108 200 62v88H0z" className="fill-brand-hover" />
      <circle cx="82" cy="78" r="50" className="fill-card" />
      <circle cx="82" cy="78" r="37" className="fill-muted" />
      <path
        d="M54 88c0-21 14-34 31-34 15 0 26 10 27 25-7-6-13-8-20-7-10 1-16 8-17 19-8 4-17 3-21-3z"
        className="fill-chart-3"
      />
      <path d="m66 62 12 14M82 55l5 17M98 57l-4 15" className="fill-none stroke-warning" strokeWidth="3" strokeLinecap="round" />
      <circle cx="92" cy="95" r="6" className="fill-brand" />
      <circle cx="104" cy="90" r="5" className="fill-brand" />
      <rect x="176" y="32" width="18" height="9" rx="4.5" className="fill-card" />
      <circle cx="160" cy="37" r="22" className="fill-card" />
      <circle cx="160" cy="37" r="16" className="fill-foreground" />
      <circle cx="160" cy="37" r="9" className="fill-chart-3" />
      <path d="M148 84v46M142 84v12a6 6 0 0 0 12 0V84" className="fill-none stroke-card" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}

function Chip({ className, style, children }: { className?: string; style?: React.CSSProperties; children: React.ReactNode }) {
  return (
    <span style={style} className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold', className)}>
      {children}
    </span>
  );
}

export function PromptCard({ className }: { className?: string }) {
  return (
    <Panel className={cn('p-4', className)}>
      <p className="rounded-lg bg-muted px-3 py-2 text-sm font-medium">Announce our weekend brunch</p>
      <div className="mt-3 flex gap-2.5">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 animate-pop text-primary [animation-delay:800ms]" />
        <p className="animate-fade-up text-sm [animation-delay:950ms] leading-relaxed text-muted-foreground">{CAPTION}</p>
      </div>
    </Panel>
  );
}

export function ScheduleChip({ className }: { className?: string }) {
  return (
    <Panel className={cn('flex items-center gap-3 py-2.5 pl-2.5 pr-4', className)}>
      <span className="flex h-9 w-9 animate-pop items-center justify-center rounded-lg bg-accent [animation-delay:750ms] text-accent-foreground">
        <CalendarClock className="h-[18px] w-[18px]" />
      </span>
      <span className="text-sm font-semibold leading-tight">
        Saturday, 9:00 AM
        <span className="block text-xs font-medium text-muted-foreground">Scheduled</span>
      </span>
    </Panel>
  );
}

export function ApprovedChip({ className }: { className?: string }) {
  return (
    <Panel className={cn('flex items-center gap-2 rounded-full py-2 pl-2 pr-4 text-sm font-semibold', className)}>
      <span className="flex h-6 w-6 animate-pop items-center justify-center rounded-full bg-success [animation-delay:900ms] text-success-foreground">
        <Check className="h-3.5 w-3.5" strokeWidth={3} />
      </span>
      Approved
    </Panel>
  );
}

export function PostCard({ className, published }: { className?: string; published?: boolean }) {
  return (
    <Panel className={cn('overflow-hidden', className)}>
      <div className="flex items-center gap-2 p-3">
        <PlatformMark platform="instagram" size="sm" />
        <span className="text-sm font-semibold">Your page</span>
        {published && <Chip style={order(4)} className="seq-pop ml-auto bg-success-soft text-success">Published</Chip>}
      </div>
      <div className="overflow-hidden">
        <BrunchArt className="photo-settle aspect-[4/3] w-full" />
      </div>
      <p className="px-3 pb-3 pt-2.5 text-xs leading-relaxed text-muted-foreground">{CAPTION}</p>
    </Panel>
  );
}

export function ComposeCard({ className }: { className?: string }) {
  return (
    <Panel className={cn('p-4 sm:p-5', className)}>
      <div className="flex flex-wrap gap-1.5">
        <Chip className="bg-primary text-primary-foreground">Friendly</Chip>
        <Chip className="bg-muted text-muted-foreground">Professional</Chip>
        <Chip className="bg-muted text-muted-foreground">Casual</Chip>
      </div>
      <p style={order(2)} className="seq-rise mt-3.5 text-sm font-medium leading-relaxed">{CAPTION}</p>
      <p style={order(5)} className="seq-rise mt-2 text-sm text-primary">#weekendbrunch #freshbakes</p>
      <div className="mt-4 flex items-center gap-1.5 border-t pt-3.5">
        <span style={order(8)} className="seq-pop inline-flex"><PlatformMark platform="instagram" size="sm" /></span>
        <span style={order(9)} className="seq-pop inline-flex"><PlatformMark platform="facebook" size="sm" /></span>
        <span style={order(11)} className="seq-pop ml-auto rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">Schedule</span>
      </div>
    </Panel>
  );
}

const WEEK: { day: string; posts: PlatformKey[] }[] = [
  { day: 'Mon', posts: ['facebook'] },
  { day: 'Tue', posts: ['instagram', 'telegram'] },
  { day: 'Wed', posts: [] },
  { day: 'Thu', posts: ['youtube'] },
  { day: 'Fri', posts: ['facebook', 'instagram'] },
  { day: 'Sat', posts: [] },
  { day: 'Sun', posts: ['telegram'] },
];

export function WeekCalendar({ className }: { className?: string }) {
  return (
    <Panel className={cn('p-3 sm:p-5', className)}>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm font-semibold sm:text-base">This week</p>
        <div className="flex gap-0.5 rounded-lg bg-muted p-0.5 text-xs font-semibold text-muted-foreground">
          <span className="px-2.5 py-1">Month</span>
          <span className="rounded-md bg-card px-2.5 py-1 text-foreground shadow-card">Week</span>
          <span className="px-2.5 py-1">List</span>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {WEEK.map(({ day, posts }, column) => {
          const chosen = day === 'Sat';
          return (
            <div key={day} className="min-w-0">
              <p className={cn('mb-1.5 text-center text-xs font-semibold', chosen ? 'text-primary' : 'text-muted-foreground')}>{day}</p>
              <div
                className={cn(
                  'relative flex h-36 flex-col items-center gap-1.5 rounded-lg pt-2 sm:h-44',
                  chosen ? 'bg-accent' : 'bg-muted'
                )}
              >
                {posts.map((p, i) => (
                  <span key={p} style={order(column + i)} className="seq-pop inline-flex"><PlatformMark platform={p} size="sm" /></span>
                ))}
                {chosen && (
                  <>
                    <span style={order(9)} className="seq-fade absolute inset-0 rounded-lg ring-2 ring-primary" />
                    <span style={order(10)} className="seq-pop w-[calc(100%-0.5rem)] max-w-[3rem]">
                      <BrunchArt className="aspect-square w-full rounded-md" />
                    </span>
                    <span style={order(12)} className="seq-pop inline-flex"><PlatformMark platform="instagram" size="sm" /></span>
                    <span style={order(13)} className="seq-pop inline-flex"><PlatformMark platform="facebook" size="sm" /></span>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

export function ApprovalCard({ className }: { className?: string }) {
  return (
    <Panel className={cn('p-4', className)}>
      <div className="flex gap-3">
        <BrunchArt className="h-14 w-14 shrink-0 rounded-lg" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">Weekend brunch</p>
          {/* Both labels share one place. At rest the second one shows. */}
          <span className="mt-1.5 grid justify-items-start [&>*]:[grid-area:1/1]">
            <Chip className="seq-before bg-warning-soft text-warning">Pending review</Chip>
            <Chip className="seq-after bg-success-soft text-success"><Check className="h-3 w-3" strokeWidth={3} />Approved</Chip>
          </span>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 text-center text-xs font-semibold">
        <span className="rounded-lg bg-muted py-2">Needs changes</span>
        <span className="seq-press rounded-lg bg-success py-2 text-success-foreground">Approve</span>
      </div>
    </Panel>
  );
}

// Heights only show what the chart looks like, so no figures are printed.
const BARS = [
  [38, 22], [54, 30], [30, 44], [66, 36], [48, 58], [82, 52], [60, 40],
];

export function AnalyticsCard({ className }: { className?: string }) {
  return (
    <Panel className={cn('p-4 sm:p-5', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold sm:text-base">Posts by platform</p>
        <div className="flex gap-3 text-xs font-medium text-muted-foreground">
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-chart-1" />Instagram</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-chart-2" />Facebook</span>
        </div>
      </div>
      <div className="mt-5 flex h-36 items-end justify-between gap-2 border-b sm:h-44 sm:gap-4">
        {BARS.map(([a, b], i) => (
          <div key={i} className="flex h-full flex-1 items-end justify-center gap-0.5 sm:gap-1">
            <span className="seq-grow w-full max-w-[1rem] rounded-t bg-chart-1" style={{ height: `${a}%`, ...order(i) }} />
            <span className="seq-grow w-full max-w-[1rem] rounded-t bg-chart-2" style={{ height: `${b}%`, ...order(i + 1) }} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between gap-2 text-xs text-muted-foreground sm:gap-4">
        {WEEK.map(({ day }) => <span key={day} className="flex-1 text-center">{day}</span>)}
      </div>
    </Panel>
  );
}

export function StatusList({ className }: { className?: string }) {
  return (
    <Panel className={cn('flex flex-col items-start gap-2 p-3.5', className)}>
      <Chip style={order(6)} className="seq-pop bg-success-soft text-success">Published</Chip>
      <Chip style={order(8)} className="seq-pop bg-info-soft text-info">Scheduled</Chip>
      <Chip style={order(10)} className="seq-pop bg-destructive-soft text-destructive">Failed</Chip>
    </Panel>
  );
}

export function ReviewRequestCard({ className }: { className?: string }) {
  return (
    <Panel className={cn('p-4', className)}>
      <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Mail className="h-4 w-4" /> Review request
      </p>
      <p className="mt-2.5 text-sm font-medium leading-relaxed">Thanks for joining us for brunch. How was it?</p>
      <div className="mt-3 flex gap-1 text-chart-3">
        {[0, 1, 2, 3, 4].map((i) => <Star key={i} style={order(2 + i)} className="seq-pop h-5 w-5" />)}
      </div>
      <span style={order(8)} className="seq-rise mt-3.5 block rounded-lg bg-primary py-2 text-center text-xs font-semibold text-primary-foreground">Leave a review</span>
    </Panel>
  );
}
