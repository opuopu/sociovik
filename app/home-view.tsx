'use client';

import Link from 'next/link';
import Image from 'next/image';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Button } from '@/components/ui/button';
import { Reveal } from '@/components/ux/reveal';
import { ClosingCta, FeatureRow, PhotoStage, Wrap, photoUrl } from '@/components/marketing/sections';
import { PlatformMark, type PlatformKey } from '@/components/marketing/platforms';
import {
  AnalyticsCard, ApprovalCard, ApprovedChip, ComposeCard, PostCard, PromptCard,
  ReviewRequestCard, ScheduleChip, StatusList, WeekCalendar,
} from '@/components/marketing/mockups';
import type { CmsContent } from '@/lib/cms-server';
import { ArrowRight } from 'lucide-react';

const platforms: { key: PlatformKey; name: string }[] = [
  { key: 'facebook', name: 'Facebook' },
  { key: 'instagram', name: 'Instagram' },
  { key: 'youtube', name: 'YouTube' },
  { key: 'telegram', name: 'Telegram' },
];

const steps = [
  { step: '1', title: 'Connect your accounts', description: 'Link your social media accounts to a workspace.' },
  { step: '2', title: 'Create with AI', description: 'Generate post content from a prompt.' },
  { step: '3', title: 'Schedule & analyze', description: 'Schedule posts and review their performance.' },
];

// Plain text only: non-strings are ignored and the value is rendered as a text node.
function cmsText(v: unknown, max = 300): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
}

export function HomeView({ cms }: { cms: CmsContent }) {
  const heroTitle = cmsText(cms.hero_title, 120);
  const heroSubtitle = cmsText(cms.hero_subtitle, 300);
  const heroCta = cmsText(cms.hero_cta, 40);
  const featuresTitle = cmsText(cms.features_title, 120);
  const featuresSubtitle = cmsText(cms.features_subtitle, 300);
  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content">
        {/* Hero */}
        <section className="on-dark overflow-hidden bg-sidebar pt-16 text-white">
          <div className="relative mx-auto max-w-[96rem] lg:flex lg:min-h-[44rem] lg:items-center">
            <div className="stagger relative z-10 px-4 [--stagger-step:110ms] pb-10 pt-14 sm:px-6 sm:pt-20 lg:w-[48%] lg:py-20 lg:pl-[clamp(2rem,calc(50vw-38rem),10rem)]">
              <h1
                className={
                  heroTitle
                    ? 'text-4xl font-bold leading-[1.08] sm:text-5xl xl:text-6xl'
                    : 'text-5xl font-bold leading-[1.04] sm:text-6xl xl:text-7xl'
                }
              >
                {heroTitle ?? (
                  <>
                    <span className="block">Create.</span> <span className="block">Schedule.</span>{' '}
                    <span className="block">Automate.</span>{' '}
                    <span className="mt-3 block text-3xl font-medium leading-tight sm:text-4xl xl:text-5xl">All in one place.</span>
                  </>
                )}
              </h1>
              <p className="mt-6 max-w-md text-lg leading-relaxed text-sidebar-foreground">
                {heroSubtitle ?? 'Create content with AI, schedule posts, and review performance from one workspace.'}
              </p>
              <div className="mt-9 flex flex-col gap-3 sm:flex-row">
                <Button size="lg" asChild>
                  <Link href="/signup">
                    {heroCta ?? 'Start for free'} <ArrowRight className="ml-2 h-4 w-4" />
                  </Link>
                </Button>
                <Button size="lg" variant="secondary" asChild>
                  <Link href="/pricing">View pricing</Link>
                </Button>
              </div>
              <p className="mt-5 text-sm text-sidebar-foreground">Free plan: 150 tokens per day</p>
            </div>

            <div className="relative h-[30rem] sm:h-[40rem] lg:absolute lg:inset-y-0 lg:right-0 lg:h-auto lg:w-[54%]">
              {/* The photo fades into the teal on the side where the text sits. */}
              <div className="absolute inset-0 overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_18%)] lg:[mask-image:linear-gradient(to_right,transparent,black_34%)] 2xl:[mask-image:linear-gradient(to_right,transparent,black_34%,black_88%,transparent)]">
                <Image
                  src={photoUrl('1494790108377-be9c29b29330', 1600)}
                  alt="A woman in a red top laughing"
                  fill
                  priority
                  sizes="(min-width: 1536px) 830px, (min-width: 1024px) 54vw, 100vw"
                  className="photo-settle object-cover object-top"
                />
                <div className="absolute inset-0 bg-sidebar-accent/25" />
              </div>

              <div className="absolute right-4 top-12 animate-fade-up [animation-delay:450ms] sm:right-8 lg:top-28 xl:right-10">
                <ScheduleChip className="animate-float [animation-delay:1.2s]" />
              </div>
              <div className="absolute left-4 top-[44%] hidden animate-fade-up [animation-delay:600ms] sm:block lg:left-[6%]">
                <ApprovedChip />
              </div>
              <div className="absolute bottom-5 left-4 w-[17rem] animate-fade-up [animation-delay:300ms] sm:bottom-10 sm:left-8 lg:left-0 xl:bottom-14 xl:w-[19rem]">
                <PromptCard />
              </div>
              <div className="absolute bottom-10 right-8 hidden w-52 animate-fade-up [animation-delay:750ms] sm:block xl:bottom-14 xl:right-10 xl:w-56">
                <PostCard className="animate-float [animation-delay:2.4s]" />
              </div>
            </div>
          </div>
        </section>

        {/* Platforms */}
        <section aria-labelledby="platforms-title" className="border-b py-10">
          <Wrap className="flex flex-col gap-6 xl:flex-row xl:items-center xl:justify-between">
            <h2 id="platforms-title" className="text-lg font-semibold">Connect and manage several social accounts from one dashboard</h2>
            <ul className="stagger grid grid-cols-2 gap-x-8 gap-y-4 [--stagger-step:80ms] sm:flex sm:flex-wrap">
              {platforms.map((p) => (
                <li key={p.key} className="flex items-center gap-2.5 text-sm font-semibold">
                  <PlatformMark platform={p.key} size="md" />
                  {p.name}
                </li>
              ))}
            </ul>
          </Wrap>
        </section>

        {/* Features: the pictures follow one post through the product. */}
        <section id="features" className="scroll-mt-16 py-20 sm:py-28">
          <Wrap>
            <Reveal stagger className="max-w-3xl [--stagger-step:100ms]">
              <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:text-5xl">
                {featuresTitle ?? 'Everything you need to manage social media'}
              </h2>
              <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground">
                {featuresSubtitle ?? 'AI content creation, scheduling, publishing, analytics and team collaboration in one platform.'}
              </p>
            </Reveal>

            <div className="mt-16 space-y-24 sm:mt-20 lg:space-y-32">
              <FeatureRow
                title="Start with a prompt, not a blank page"
                description="Generate posts, captions and hashtags with AI, tailored to each platform."
                points={['Choose the tone and the platform', 'Create images for your posts too']}
                visual={
                  <PhotoStage photo="1515378791036-0648a3ef77b2" alt="Hands typing on a laptop at a wooden desk" position="object-[35%_50%] sm:object-center">
                    <ComposeCard className="absolute inset-x-4 bottom-4 sm:inset-x-auto sm:-bottom-8 sm:right-6 sm:w-80" />
                  </PhotoStage>
                }
              />

              <FeatureRow
                flip
                title="Pick a time. It publishes itself."
                description="Schedule posts for a time you choose. They are published automatically at the time you set."
                points={['See the plan by month, week or list', 'Publish to your accounts from one place']}
                visual={
                  <div className="rounded-2xl bg-accent px-3 py-8 sm:px-10 sm:py-14">
                    <WeekCalendar />
                  </div>
                }
              />

              <FeatureRow
                title="Get a yes before it goes live"
                description="Invite teammates and clients with role-based access to each workspace, then review and approve content in one queue."
                points={['Approve a post or ask for changes', 'Access follows each person’s role']}
                visual={
                  <PhotoStage photo="1600880292203-757bb62b4baf" alt="Two colleagues giving each other a high five at a desk" position="object-[60%_50%] sm:object-center">
                    <ApprovalCard className="absolute inset-x-4 bottom-4 sm:inset-x-auto sm:-bottom-8 sm:left-6 sm:w-72" />
                  </PhotoStage>
                }
              />

              <FeatureRow
                flip
                title="See how your posts are doing"
                description="Review post performance in the analytics dashboard and reports."
                points={['Filter by date and platform', 'Spot failed posts and try them again']}
                visual={
                  <div className="relative rounded-2xl bg-muted px-3 pb-24 pt-8 sm:py-14 sm:pl-8 sm:pr-32">
                    <AnalyticsCard />
                    <StatusList className="absolute bottom-5 right-3 flex-row sm:bottom-auto sm:right-4 sm:top-1/2 sm:-translate-y-1/2 sm:flex-col" />
                  </div>
                }
              />

              <FeatureRow
                title="Ask your customers for a review"
                description="Keep your customers, message templates and review campaigns together, and send review requests by email."
                visual={
                  <PhotoStage photo="1556742049-0cfed4f6a45d" alt="A customer paying by phone at a shop counter" position="object-[15%_50%] sm:object-center">
                    <ReviewRequestCard className="absolute inset-x-4 bottom-4 sm:inset-x-auto sm:-bottom-8 sm:right-6 sm:w-64" />
                  </PhotoStage>
                }
              />
            </div>
          </Wrap>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="scroll-mt-16 bg-muted py-20 sm:py-28">
          <Wrap>
            <Reveal stagger className="[--stagger-step:100ms]">
              <h2 className="text-3xl font-bold leading-tight sm:text-4xl">How SocioVik works</h2>
              <p className="mt-4 text-lg text-muted-foreground">Three steps from setup to published posts.</p>
            </Reveal>
            <ol className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8 lg:gap-12">
              {steps.map((step, i) => (
                <li key={step.step}>
                  <Reveal delay={i * 120} className="flex gap-6 md:block">
                    <span aria-hidden="true" className="seq-pop inline-block w-12 shrink-0 text-6xl font-bold leading-none text-brand md:block lg:text-7xl">{step.step}</span>
                    <div className="md:mt-6 md:border-t-2 md:border-foreground md:pt-5">
                      <h3 className="text-xl font-bold">{step.title}</h3>
                      <p className="mt-2 leading-relaxed text-muted-foreground">{step.description}</p>
                    </div>
                  </Reveal>
                </li>
              ))}
            </ol>
          </Wrap>
        </section>

        <div className="pt-20 sm:pt-28">
          <ClosingCta
            title="Start with the free plan"
            text="Create an account and try SocioVik at no cost."
            actions={
              <>
                <Button size="lg" asChild>
                  <Link href="/signup">Get started for free <ArrowRight className="ml-2 h-4 w-4" /></Link>
                </Button>
                <Button size="lg" variant="outline" asChild>
                  <Link href="/pricing">See pricing</Link>
                </Button>
              </>
            }
            visual={<PostCard published className="absolute right-12 top-14 hidden w-72 lg:block xl:right-24 xl:w-80" />}
          />
        </div>
      </main>

      <Footer />
    </div>
  );
}
