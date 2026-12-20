import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, type LucideIcon } from 'lucide-react';
import { Reveal } from '@/components/ux/reveal';
import { cn } from '@/lib/utils';

export function photoUrl(id: string, width: number) {
  return `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&q=80&w=${width}`;
}

/** Same side margins for every public section. */
export function Wrap({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn('mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8', className)}>{children}</div>;
}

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

/** The header of every public page: white type on dark teal, text arriving line by line. */
export function PageHero({ title, lead, aside, photo, overlap, compact, children }: PageHeroProps) {
  return (
    <section className="on-dark relative overflow-hidden bg-sidebar pt-16 text-white">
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
            <div className="absolute inset-0 bg-sidebar/30" />
          </div>
        )}
      </div>
    </section>
  );
}

export interface NextStep {
  href: string;
  icon: LucideIcon;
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
        <Reveal stagger className="mt-8 grid gap-5 [--stagger-step:80ms] md:grid-cols-3">
          {steps.map((step) => (
            <Link key={step.href} href={step.href} className="lift group flex flex-col rounded-xl bg-card p-6 shadow-card">
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                <step.icon className="h-6 w-6" aria-hidden="true" />
              </span>
              <span className="mt-6 flex items-center gap-2 text-lg font-semibold">
                {step.title}
                <ArrowRight
                  className="h-4 w-4 text-primary transition-transform duration-200 ease-out-soft group-hover:translate-x-1"
                  aria-hidden="true"
                />
              </span>
              <span className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{step.text}</span>
            </Link>
          ))}
        </Reveal>
      </Wrap>
    </section>
  );
}

interface FeatureRowProps {
  title: string;
  description: string;
  points?: string[];
  visual: React.ReactNode;
  /** Put the visual on the left from the large breakpoint up. */
  flip?: boolean;
}

export function FeatureRow({ title, description, points, visual, flip }: FeatureRowProps) {
  return (
    <div className="grid items-center gap-8 lg:grid-cols-12 lg:gap-16">
      <Reveal className={cn('lg:col-span-5', flip && 'lg:order-2')}>
        <h3 className="text-2xl font-bold leading-tight sm:text-3xl">{title}</h3>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">{description}</p>
        {points && (
          <ul className="mt-6 space-y-2.5 border-l-2 border-primary pl-5 text-base font-medium">
            {points.map((p, i) => <li key={p} className="seq-rise" style={{ '--i': i } as React.CSSProperties}>{p}</li>)}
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
  children?: React.ReactNode;
}

/** A photo with a product card laid over it. The ratio is fixed, so nothing moves while it loads. */
export function PhotoStage({ photo, alt, position, children }: PhotoStageProps) {
  return (
    <div className="photo-depth relative">
      <div className="relative aspect-[4/5] overflow-hidden rounded-2xl bg-muted sm:aspect-[3/2]">
        <Image
          src={photoUrl(photo, 1400)}
          alt={alt}
          fill
          sizes="(min-width: 1280px) 700px, (min-width: 1024px) 56vw, (min-width: 640px) 100vw, 130vw"
          className={cn('photo-depth-image object-cover', position)}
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
  visual?: React.ReactNode;
}

export function ClosingCta({ title, text, actions, visual }: ClosingCtaProps) {
  const buttons = (
    <div className={cn('mt-8 flex flex-col gap-3 sm:flex-row', !visual && 'lg:mt-0 lg:shrink-0')}>{actions}</div>
  );
  return (
    <section className="pb-20 sm:pb-28">
      <Wrap>
        <Reveal>
          <div
            className={cn(
              'relative overflow-hidden rounded-2xl bg-accent px-6 py-12 sm:px-12 sm:py-16 lg:px-16',
              visual ? 'lg:py-20' : 'lg:flex lg:items-center lg:justify-between lg:gap-12'
            )}
          >
            <div className="max-w-xl">
              <h2 className="text-3xl font-bold leading-tight sm:text-4xl">{title}</h2>
              <p className="mt-4 text-lg text-muted-foreground">{text}</p>
              {visual && buttons}
            </div>
            {visual ?? buttons}
          </div>
        </Reveal>
      </Wrap>
    </section>
  );
}
