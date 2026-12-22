import { Badge, type BadgeProps } from '@/components/ui/badge';
import { PLAN_CONFIG, type Plan } from '@/lib/supabase';
import { cn } from '@/lib/utils';

const PLAN_VARIANTS: Record<string, BadgeProps['variant']> = {
  free: 'neutral',
  essential: 'info',
  premium: 'default',
};

interface PlanBadgeProps {
  /** Stored plan key. `premium` shows as Professional and `ultimate` as Agency (ADR-014). */
  plan?: string | null;
  className?: string;
}

export function PlanBadge({ plan, className }: PlanBadgeProps) {
  const key = (plan || 'free').toLowerCase();
  const name = Object.prototype.hasOwnProperty.call(PLAN_CONFIG, key) ? PLAN_CONFIG[key as Plan].name : key;
  return (
    <Badge
      variant={PLAN_VARIANTS[key] ?? 'neutral'}
      className={cn(
        'whitespace-nowrap',
        key === 'ultimate' && 'bg-accent-foreground text-white hover:bg-accent-foreground',
        className
      )}
    >
      {name}
    </Badge>
  );
}
