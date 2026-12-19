import * as React from 'react';
import Image from 'next/image';
import { ApprovedChip, PromptCard, ScheduleChip } from '@/components/marketing/mockups';
import { Logo } from '@/components/ux/logo';
import { cn } from '@/lib/utils';

const PANELS = {
  login: {
    photo: '1517365830460-955ce3ccd263',
    position: 'object-[50%_20%]',
    headline: 'Plan, create and publish your social posts in one place.',
    text: 'Your calendar, drafts and team are right where you left them.',
  },
  signup: {
    photo: '1521119989659-a83eee488004',
    position: 'object-[50%_30%]',
    headline: 'From first idea to published post.',
    text: 'Write with AI help, schedule on one calendar and work with your team.',
  },
} as const;

interface AuthShellProps {
  children: React.ReactNode;
  title?: React.ReactNode;
  description?: React.ReactNode;
  /** Shown under the form, for example a link to the other sign-in page. */
  footer?: React.ReactNode;
  /** Adds a photo panel beside the form on large screens. */
  photo?: keyof typeof PANELS;
}

export function AuthShell({ children, title, description, footer, photo }: AuthShellProps) {
  const heading = title && (
    <div className={cn('mb-8', !photo && 'text-center')}>
      <h1 className="text-2xl font-bold text-foreground sm:text-3xl">{title}</h1>
      {description && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>}
    </div>
  );
  const foot = footer && <div className="mt-8 text-center text-sm text-muted-foreground">{footer}</div>;

  if (!photo) {
    return (
      <main
        id="main-content"
        className="flex min-h-screen flex-col items-center justify-center bg-muted px-4 py-10"
      >
        <div className="w-full max-w-md">
          <div className="mb-8 flex justify-center">
            <Logo href="/" size="lg" />
          </div>
          {heading}
          <div className="rounded-xl bg-card p-6 shadow-card sm:p-8">{children}</div>
          {foot}
        </div>
      </main>
    );
  }

  const panel = PANELS[photo];

  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-2">
      <main id="main-content" className="flex flex-col px-4 py-8 sm:px-8 lg:px-12">
        <Logo href="/" className="self-start" />
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
          {heading}
          {children}
          {foot}
        </div>
      </main>

      <aside className="sticky top-0 hidden h-screen overflow-hidden bg-sidebar lg:block">
        <Image
          src={`https://images.unsplash.com/photo-${panel.photo}?auto=format&fit=crop&q=80&w=1600`}
          alt=""
          fill
          priority
          sizes="(min-width: 1024px) 50vw, 1px"
          className={cn('photo-settle object-cover', panel.position)}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-sidebar via-sidebar/40 via-40% to-transparent to-70%" />

        {/* Illustrations of the product, not real data. */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="absolute right-[7%] top-[9%] animate-fade-up [animation-delay:200ms]">
            <ScheduleChip className="animate-float" />
          </div>
          <div className="absolute left-[7%] top-[46%] animate-fade-up [animation-delay:350ms]">
            <ApprovedChip />
          </div>
          <div className="absolute right-[7%] top-[54%] w-64 animate-fade-up [animation-delay:500ms]">
            <PromptCard />
          </div>
        </div>

        <div className="stagger absolute inset-x-0 bottom-0 p-10 [--stagger-step:110ms] xl:p-14">
          <p className="max-w-lg text-3xl font-bold leading-tight text-white xl:text-4xl">{panel.headline}</p>
          <p className="mt-3 max-w-md text-base leading-relaxed text-sidebar-foreground">{panel.text}</p>
        </div>
      </aside>
    </div>
  );
}
