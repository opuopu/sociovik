import * as React from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { PlatformIcon } from '@/components/marketing/platforms';
import { Skeleton } from '@/components/ux/skeleton';
import { PLATFORM_PUBLISH_CONFIG, STATUS_CONFIG, type PostStatus } from '@/lib/publish';

const CHIP_TONES: Record<PostStatus, string> = {
  draft: 'bg-muted text-muted-foreground',
  scheduled: 'bg-info-soft text-info',
  queued: 'bg-warning-soft text-warning',
  publishing: 'bg-warning-soft text-warning',
  published: 'bg-success-soft text-success',
  failed: 'bg-destructive-soft text-destructive',
  cancelled: 'bg-muted text-muted-foreground',
  pending_approval: 'bg-accent text-accent-foreground',
};

/** Status chip used by every Publish list. */
export function StatusChip({ status, className }: { status: string; className?: string }) {
  const key = (status in CHIP_TONES ? status : 'draft') as PostStatus;
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold',
        CHIP_TONES[key],
        className
      )}
    >
      {STATUS_CONFIG[key].label}
    </span>
  );
}

/** Platform icon on the platform's own brand colour (data, not theme). */
export function PlatformTile({ platform, className }: { platform?: string | null; className?: string }) {
  const pc = platform ? PLATFORM_PUBLISH_CONFIG[platform as keyof typeof PLATFORM_PUBLISH_CONFIG] : undefined;
  return (
    <div
      className={cn(
        'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-sm font-bold',
        pc ? 'text-white' : 'bg-muted text-muted-foreground',
        className
      )}
      style={pc ? { backgroundColor: pc.color } : undefined}
      aria-hidden="true"
    >
      {platform ? <PlatformIcon platform={platform} className="h-1/2 w-1/2" /> : '?'}
    </div>
  );
}

interface PostRowProps {
  platform?: string | null;
  title: React.ReactNode;
  /** Small line under the title, for example platform and date. */
  meta?: React.ReactNode;
  status?: string;
  /** Extra content under the meta line, for example an error. */
  children?: React.ReactNode;
  /** Shown before the platform tile, for example a checkbox. */
  leading?: React.ReactNode;
  /** Right-hand actions. Always visible, so they work on touch. */
  actions?: React.ReactNode;
  /** Trailing, non-interactive info such as a time. */
  aside?: React.ReactNode;
  tone?: 'default' | 'danger';
  className?: string;
  /** Replaces the platform tile, for example a media preview. */
  thumb?: React.ReactNode;
}

/** One post row, shared by Scheduled, Published, Failed and Collections. */
export function PostRow({
  platform, title, meta, status, children, leading, actions, aside, tone = 'default', className, thumb,
}: PostRowProps) {
  return (
    <div
      className={cn(
        'flex items-center gap-3 rounded-xl border bg-card p-3 shadow-card transition-shadow hover:shadow-card-hover sm:p-4',
        // A row with details needs the full width on a phone, so its actions move below.
        children && 'flex-wrap items-start sm:flex-nowrap sm:items-center',
        tone === 'danger' ? 'border-destructive/25' : 'border-border/70',
        className
      )}
    >
      {leading}
      {thumb ?? <PlatformTile platform={platform} />}
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 break-words text-sm font-semibold text-foreground">{title}</p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          {meta && <span className="text-xs text-muted-foreground">{meta}</span>}
          {status && <StatusChip status={status} />}
        </div>
        {children}
      </div>
      {aside}
      {actions && (
        <div className={cn('flex shrink-0 items-center gap-1', children && 'w-full justify-end sm:w-auto')}>{actions}</div>
      )}
    </div>
  );
}

interface RowIconButtonProps {
  label: string;
  onClick?: () => void;
  danger?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}

/** 40px icon action with an accessible name. */
export function RowIconButton({ label, onClick, danger, disabled, children }: RowIconButtonProps) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'text-muted-foreground',
        danger && 'hover:bg-destructive-soft hover:text-destructive'
      )}
    >
      {children}
    </Button>
  );
}

/** Same loading placeholder for every Publish list. */
export function PostListLoading({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-xl border border-border/70 bg-card p-4 shadow-card">
          <Skeleton className="h-10 w-10 shrink-0 rounded-lg" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-6 w-20 rounded-full" />
        </div>
      ))}
    </div>
  );
}
