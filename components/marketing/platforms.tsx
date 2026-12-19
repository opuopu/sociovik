import { AtSign, Facebook, Instagram, Linkedin, Music2, Pin, Send, X, Youtube, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export type PlatformKey =
  | 'facebook' | 'instagram' | 'youtube' | 'telegram'
  | 'linkedin' | 'x' | 'threads' | 'pinterest' | 'tiktok';

// Brand colours belong to the platforms, not to our palette.
const MARKS: Record<PlatformKey, { icon: LucideIcon; color: string }> = {
  facebook: { icon: Facebook, color: '#1877F2' },
  instagram: { icon: Instagram, color: '#D62976' },
  youtube: { icon: Youtube, color: '#E60000' },
  telegram: { icon: Send, color: '#1C8DC4' },
  linkedin: { icon: Linkedin, color: '#0A66C2' },
  x: { icon: X, color: '#0F1419' },
  threads: { icon: AtSign, color: '#0F1419' },
  pinterest: { icon: Pin, color: '#E60023' },
  tiktok: { icon: Music2, color: '#0F1419' },
};

/** The bare icon for a platform id as stored with posts and accounts. Falls back to its initial. */
export function PlatformIcon({ platform, className }: { platform: string; className?: string }) {
  const mark = MARKS[(platform === 'twitter' ? 'x' : platform) as PlatformKey];
  if (!mark) return <span aria-hidden="true">{platform[0]?.toUpperCase()}</span>;
  return <mark.icon aria-hidden="true" className={className} />;
}

const SIZES = {
  sm: { tile: 'h-6 w-6 rounded-md', icon: 'h-3.5 w-3.5' },
  md: { tile: 'h-9 w-9 rounded-lg', icon: 'h-[18px] w-[18px]' },
  lg: { tile: 'h-12 w-12 rounded-xl', icon: 'h-6 w-6' },
} as const;

interface PlatformMarkProps {
  platform: PlatformKey;
  size?: keyof typeof SIZES;
  /** Quiet style for platforms that are not available yet. */
  muted?: boolean;
  className?: string;
}

/** Decorative: always place it next to the platform name. */
export function PlatformMark({ platform, size = 'md', muted, className }: PlatformMarkProps) {
  const { icon: Icon, color } = MARKS[platform];
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center',
        muted ? 'bg-muted text-muted-foreground' : 'text-white',
        SIZES[size].tile,
        className
      )}
      style={muted ? undefined : { backgroundColor: color }}
    >
      <Icon className={SIZES[size].icon} />
    </span>
  );
}
