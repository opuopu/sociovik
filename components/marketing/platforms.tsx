import { forwardRef } from 'react';
import { AtSign, Facebook, Instagram, Linkedin, Music2, Pin, Send, X, Youtube, type LucideIcon, type LucideProps } from 'lucide-react';
import { cn } from '@/lib/utils';

export type PlatformKey =
  | 'facebook' | 'instagram' | 'youtube' | 'telegram'
  | 'linkedin' | 'x' | 'threads' | 'pinterest' | 'tiktok' | 'bluesky' | 'tumblr';

/** Bluesky butterfly, drawn to match the lucide icons' props. */
const Butterfly: LucideIcon = forwardRef<SVGSVGElement, LucideProps>(function Butterfly(props, ref) {
  return (
    <svg ref={ref} viewBox="0 0 24 24" fill="currentColor" stroke="none" {...props}>
      <path d="M12 10.8c-1.087-2.114-4.046-6.053-6.798-7.995C2.566.944 1.561 1.266.902 1.565.139 1.908 0 3.08 0 3.768c0 .69.378 5.65.624 6.479.815 2.736 3.713 3.66 6.383 3.364.136-.02.275-.039.415-.056-.138.022-.276.04-.415.056-3.912.58-7.387 2.005-2.83 7.078 5.013 5.19 6.87-1.113 7.823-4.308.953 3.195 2.05 9.271 7.733 4.308 4.267-4.308 1.172-6.498-2.74-7.078a8.741 8.741 0 0 1-.415-.056c.14.017.279.036.415.056 2.67.297 5.568-.628 6.383-3.364.246-.828.624-5.79.624-6.478 0-.69-.139-1.861-.902-2.206-.659-.298-1.664-.62-4.3 1.24C16.046 4.748 13.087 8.687 12 10.8Z" />
    </svg>
  );
}) as unknown as LucideIcon;

/** Tumblr "t", drawn to match the lucide icons' props. */
const TumblrMark: LucideIcon = forwardRef<SVGSVGElement, LucideProps>(function TumblrMark(props, ref) {
  return (
    <svg ref={ref} viewBox="0 0 24 24" fill="currentColor" stroke="none" {...props}>
      <path d="M14.563 24c-5.093 0-7.031-3.756-7.031-6.411V9.747H5.116V6.648c3.63-1.313 4.512-4.596 4.71-6.469C9.84.051 9.941 0 9.999 0h3.517v6.114h4.801v3.633h-4.82v7.47c.016 1.001.375 2.371 2.207 2.371h.09c.631-.02 1.486-.205 1.936-.419l1.156 3.425c-.436.636-2.4 1.374-4.156 1.404h-.178l.011.002z" />
    </svg>
  );
}) as unknown as LucideIcon;

// Brand colours belong to the platforms, not to our palette.
const MARKS: Record<PlatformKey, { icon: LucideIcon; color: string }> = {
  bluesky: { icon: Butterfly, color: '#1185FE' },
  facebook: { icon: Facebook, color: '#1877F2' },
  instagram: { icon: Instagram, color: '#D62976' },
  youtube: { icon: Youtube, color: '#E60000' },
  telegram: { icon: Send, color: '#1C8DC4' },
  linkedin: { icon: Linkedin, color: '#0A66C2' },
  x: { icon: X, color: '#0F1419' },
  threads: { icon: AtSign, color: '#0F1419' },
  pinterest: { icon: Pin, color: '#E60023' },
  tiktok: { icon: Music2, color: '#0F1419' },
  tumblr: { icon: TumblrMark, color: '#001935' },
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
