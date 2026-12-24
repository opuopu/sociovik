import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Reveal } from '@/components/ux/reveal';
import { cn } from '@/lib/utils';

export function photoUrl(id: string, width: number) {
  return `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&q=80&w=${width}`;
}

/** Same side margins for every public section. */
export function Wrap({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn('mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8', className)}>{children}</div>;
}

/** Flat pastel panels behind product pictures. Text on them stays dark. */
export const PANEL_TONES = {
  lavender: 'bg-[#D9CCFB] text-[#0F1F2E]',
  aqua: 'bg-[#A9ECE4] text-[#0F1F2E]',
  pink: 'bg-[#F3C4F4] text-[#0F1F2E]',
  salmon: 'bg-[#F8B9A6] text-[#0F1F2E]',
  yellow: 'bg-[#FAD98C] text-[#0F1F2E]',
} as const;

export type PanelTone = keyof typeof PANEL_TONES;

interface PageHeroProps {
  title: React.ReactNode;
  /** Short text under the title. */
  lead?: React.ReactNode;
  /** Second column on large screens. Not used together with a photo. */
  aside?: React.ReactNode;
  /** Fades into the teal beside the title, below it on phones. */
  photo?: { id: string; alt: string; position?: string; /** No photo below the large breakpoint. */ desktopOnly?: boolean };
  /** Leaves room for content that sits half on the teal; pull that content up with HERO_OVERLAP. */
  overlap?: boolean | 'deep';
  /** Smaller header for reading pages. */
  compact?: boolean;
  children?: React.ReactNode;
}

/** Pulls the first block of a page up over a PageHero that has `overlap`. */
export const HERO_OVERLAP = 'relative z-10 -mt-24 sm:-mt-28';

/** The header of every public page: white type on teal, text arriving line by line. */
export function PageHero({ title, lead, aside, photo, overlap, compact, children }: PageHeroProps) {
  return (
    <section className="on-dark teal-fade relative overflow-hidden pt-[100px] text-white">
      <div className={cn('relative', photo && 'lg:flex lg:min-h-[30rem] lg:items-center')}>
        <Wrap
          className={cn(
            'relative z-10',
            compact ? 'py-12 sm:py-16' : 'py-16 sm:py-24',
            photo && !photo.desktopOnly && 'pb-6 sm:pb-8 lg:pb-24',
            overlap && 'pb-40 sm:pb-48',
            overlap === 'deep' && 'sm:pb-56 lg:pb-72',
            aside && 'grid gap-10 lg:grid-cols-12 lg:items-end lg:gap-16'
          )}
        >
          <div className={cn('stagger [--stagger-step:90ms]', aside && 'lg:col-span-7', photo && 'lg:max-w-[50%]')}>
            <h1
              className={cn(
                'text-balance font-bold leading-[1.08]',
                compact ? 'text-4xl sm:text-5xl' : 'max-w-3xl text-4xl sm:text-5xl lg:text-6xl'
              )}
            >
              {title}
            </h1>
            {lead && <p className="mt-5 max-w-xl text-lg leading-relaxed text-sidebar-foreground sm:text-xl">{lead}</p>}
            {children}
          </div>
          {aside && <div className="animate-fade-up [animation-delay:250ms] lg:col-span-5">{aside}</div>}
        </Wrap>

        {photo && (
          <div
            className={cn(
              'relative h-64 overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_30%)] sm:h-80 lg:absolute lg:inset-y-0 lg:right-0 lg:h-auto lg:w-[54%] lg:[mask-image:linear-gradient(to_right,transparent,black_45%)]',
              photo.desktopOnly && 'hidden lg:block'
            )}
          >
            <Image
              src={photoUrl(photo.id, 1600)}
              alt={photo.alt}
              fill
              priority
              sizes="(min-width: 1024px) 54vw, 100vw"
              className={cn('photo-settle object-cover', photo.position)}
            />
            <div className="absolute inset-0 bg-sidebar-accent/20" />
          </div>
        )}
      </div>
    </section>
  );
}

export interface NextStep {
  href: string;
  title: string;
  text: string;
}

/** Useful places to go from a page that has little to show yet. */
export function NextSteps({ title, steps }: { title: string; steps: NextStep[] }) {
  return (
    <section className="bg-muted py-16 sm:py-24">
      <Wrap>
        <Reveal>
          <h2 className="text-2xl font-bold sm:text-3xl">{title}</h2>
        </Reveal>
        <Reveal className="mt-6 divide-y border-y">
          {steps.map((step) => (
            <Link key={step.href} href={step.href} className="group grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-1 rounded py-5 transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:grid-cols-[16rem_1fr_auto]">
              <span className="text-lg font-semibold">{step.title}</span>
              <span className="col-start-1 text-base leading-relaxed text-muted-foreground md:col-start-2">{step.text}</span>
              <ArrowRight className="col-start-2 row-span-2 row-start-1 h-5 w-5 text-primary md:col-start-3 md:row-span-1" aria-hidden="true" />
            </Link>
          ))}
        </Reveal>
      </Wrap>
    </section>
  );
}

interface FeatureRowProps {
  /** Anchor for the menu links. */
  id?: string;
  title: string;
  description: string;
  points?: string[];
  visual: React.ReactNode;
  /** Put the visual on the left from the large breakpoint up. */
  flip?: boolean;
}

export function FeatureRow({ id, title, description, points, visual, flip }: FeatureRowProps) {
  return (
    <div id={id} className="grid scroll-mt-32 items-center gap-8 lg:grid-cols-12 lg:gap-16">
      <Reveal className={cn('lg:col-span-5', flip && 'lg:order-2')}>
        <h3 className="text-2xl font-bold leading-tight sm:text-3xl lg:text-4xl">{title}</h3>
        <p className="mt-5 text-base leading-relaxed sm:text-lg">{description}</p>
        {points && (
          <ul className="mt-6 divide-y border-y text-base font-medium">
            {points.map((p, i) => <li key={p} className="seq-rise py-3" style={{ '--i': i } as React.CSSProperties}>{p}</li>)}
          </ul>
        )}
      </Reveal>
      <Reveal delay={120} className="min-w-0 lg:col-span-7">{visual}</Reveal>
    </div>
  );
}

interface PhotoStageProps {
  photo: string;
  alt: string;
  position?: string;
  tone?: PanelTone;
  children?: React.ReactNode;
}

/** A photo on a pastel panel with a product card laid over it. The ratio is fixed, so nothing moves while it loads. */
export function PhotoStage({ photo, alt, position, tone = 'lavender', children }: PhotoStageProps) {
  return (
    <div className={cn('relative rounded-2xl p-4 sm:p-8', PANEL_TONES[tone])}>
      <div className="relative aspect-[4/5] overflow-hidden rounded-xl bg-muted shadow-float sm:aspect-[3/2]">
        <Image
          src={photoUrl(photo, 1400)}
          alt={alt}
          fill
          sizes="(min-width: 1280px) 700px, (min-width: 1024px) 56vw, (min-width: 640px) 100vw, 130vw"
          className={cn('object-cover', position)}
        />
      </div>
      {children}
    </div>
  );
}

interface ClosingCtaProps {
  title: string;
  text: string;
  actions: React.ReactNode;
  /** Small line under the buttons. */
  note?: string;
  visual?: React.ReactNode;
  tone?: PanelTone;
}

export function ClosingCta({ title, text, actions, note, visual, tone = 'lavender' }: ClosingCtaProps) {
  const buttons = (
    <div className={cn('mt-8 flex flex-col gap-3 sm:flex-row', !visual && 'lg:mt-0 lg:shrink-0')}>{actions}</div>
  );
  return (
    <section className="pb-20 sm:pb-28">
      <Wrap>
        <Reveal>
          <div
            className={cn(
              'relative overflow-hidden rounded-2xl px-6 py-12 sm:px-12 sm:py-16 lg:px-16',
              PANEL_TONES[tone],
              visual ? 'lg:py-20' : 'lg:flex lg:items-center lg:justify-between lg:gap-12'
            )}
          >
            <div className="max-w-xl">
              <h2 className="text-3xl font-bold leading-tight sm:text-4xl">{title}</h2>
              <p className="mt-4 text-lg">{text}</p>
              {visual && buttons}
              {note && <p className="mt-4 text-sm">{note}</p>}
            </div>
            {visual ?? buttons}
          </div>
        </Reveal>
      </Wrap>
    </section>
  );
}
