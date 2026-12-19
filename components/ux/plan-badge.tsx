import { Badge, type BadgeProps } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const PLAN_VARIANTS: Record<string, BadgeProps['variant']> = {
  free: 'neutral',
  essential: 'info',
  premium: 'default',
};

interface PlanBadgeProps {
  plan?: string | null;
  className?: string;
}

export function PlanBadge({ plan, className }: PlanBadgeProps) {
  const name = plan || 'free';
  const key = name.toLowerCase();
  return (
    <Badge
      variant={PLAN_VARIANTS[key] ?? 'neutral'}
      className={cn(
        'capitalize',
        key === 'ultimate' && 'bg-accent-foreground text-white hover:bg-accent-foreground',
        className
      )}
    >
      {name}
    </Badge>
  );
}
