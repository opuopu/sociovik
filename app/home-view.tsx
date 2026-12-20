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
  AnalyticsCard, ApprovalCard, ApprovedChip, ComposeCard, PostCard,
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

const figures = [
  { value: '4', text: 'social networks to post to from one dashboard' },
  { value: '150', text: 'free tokens every day on the free plan' },
  { value: '1', text: 'queue where your team and clients approve every post' },
];

// The stages of a post, in the order the page explains them.
const stages = ['written.', 'scheduled.', 'approved.', 'published.', 'measured.'];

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
        {/* Hero: the photo runs behind the text and fades into the white page. */}
        <section className="on-dark relative isolate overflow-hidden bg-sidebar pt-16 text-white lg:bg-transparent">
          <div className="relative lg:flex lg:min-h-[46rem] lg:items-center lg:pb-16">
            <div className="relative h-[22rem] sm:h-[34rem] lg:absolute lg:inset-0 lg:-z-10 lg:h-auto">
              <div className="absolute inset-0 overflow-hidden bg-sidebar">
                <div className="absolute inset-0 lg:left-[14%]">
                  <Image
                    src={photoUrl('1642433674125-02ebb824bc64', 2000)}
                    alt="A smiling woman in a red knitted sweater"
                    fill
                    priority
                    sizes="(min-width: 1024px) 86vw, 100vw"
                    className="photo-settle object-cover object-[50%_22%]"
                  />
                </div>
                {/* Phones: the photo sits above the text and fades down into the teal. */}
                <div className="absolute inset-0 bg-gradient-to-t from-sidebar via-transparent to-transparent lg:hidden" />
                <div className="absolute inset-0 hidden bg-[linear-gradient(90deg,hsl(196_97%_11.6%)_14%,hsl(196_80%_15%/0.9)_30%,hsl(196_60%_20%/0.6)_44%,transparent_62%)] lg:block" />
                <div className="absolute inset-x-0 bottom-0 hidden h-40 bg-gradient-to-t from-background to-transparent lg:block" />
              </div>

              <div className="absolute right-4 top-8 animate-fade-up [animation-delay:450ms] sm:right-8 lg:right-[5%] lg:top-36 xl:right-[7%]">
                <ScheduleChip className="animate-float [animation-delay:1.2s]" />
              </div>
              <div className="absolute right-[5%] top-[17rem] hidden animate-fade-up [animation-delay:600ms] lg:block xl:right-[15%]">
                <ApprovedChip />
              </div>
              <div className="absolute bottom-24 right-[7%] hidden w-56 animate-fade-up [animation-delay:750ms] xl:block">
                <PostCard className="animate-float [animation-delay:2.4s]" />
              </div>
            </div>

            <Wrap className="relative">
              <div className="stagger pb-14 pt-4 [--stagger-step:110ms] lg:max-w-[36rem] lg:py-20">
                {heroTitle && <p className="mb-4 text-base font-medium sm:text-lg">{heroTitle}</p>}
                <h1 className="text-4xl font-medium leading-[1.12] sm:text-5xl xl:text-6xl">
                  <span className="sr-only">Your next post, written, scheduled, approved, published and measured. All in one place.</span>
                  <span aria-hidden="true">
                    <span className="block">Your next post,</span>
                    <span className="word-swap font-bold">
                      {stages.map((word, i) => (
                        <span key={word} style={{ '--i': i } as React.CSSProperties}>{word}</span>
                      ))}
                    </span>
                    <span className="block">All in one place.</span>
                  </span>
                </h1>
                <p className="mt-6 max-w-md text-lg font-medium leading-relaxed">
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
              </div>
            </Wrap>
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

        {/* Key figures */}
        <section aria-label="SocioVik in numbers" className="pt-20 sm:pt-28">
          <Wrap>
            <Reveal>
              <ul className="grid gap-10 text-center md:grid-cols-3 md:gap-0 md:divide-x">
                {figures.map((figure, i) => (
                  <li key={figure.text} className="md:px-8">
                    <span style={{ '--i': i * 2 } as React.CSSProperties} className="seq-pop block text-5xl font-bold leading-none text-brand sm:text-6xl">{figure.value}</span>
                    <span className="mx-auto mt-4 block max-w-[17rem] text-base leading-relaxed">{figure.text}</span>
                  </li>
                ))}
              </ul>
            </Reveal>
          </Wrap>
        </section>

        {/* Features: the pictures follow one post through the product. */}
        <section id="features" className="scroll-mt-16 py-20 sm:py-28">
          <Wrap>
            <Reveal stagger className="mx-auto max-w-3xl text-center [--stagger-step:100ms]">
              <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:text-5xl">
                {featuresTitle ?? 'Everything you need to manage social media'}
              </h2>
              <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed">
                {featuresSubtitle ?? 'AI content creation, scheduling, publishing, analytics and team collaboration in one platform.'}
              </p>
            </Reveal>

            <div className="mt-16 space-y-24 sm:mt-20 lg:space-y-32">
              <FeatureRow
                id="create"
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
                id="schedule"
                title="Pick a time. It publishes itself."
                description="Schedule posts for a time you choose. They are published automatically at the time you set."
                points={['See the plan by month, week or list', 'Publish to your accounts from one place']}
                visual={
                  <div className="contour-panel rounded-2xl px-3 py-8 sm:px-10 sm:py-14">
                    <WeekCalendar />
                  </div>
                }
              />

              <FeatureRow
                id="approvals"
                title="Get a yes before it goes live"
                description="Invite teammates and clients with role-based access to each workspace, then review and approve content in one queue."
                points={['Approve a post or ask for changes', 'Access follows each person’s role']}
                visual={
                  <PhotoStage photo="1752650732713-44ea50ef8bba" alt="Two colleagues looking at a phone beside a laptop" position="object-[45%_50%] sm:object-center">
                    <ApprovalCard className="absolute inset-x-4 bottom-4 sm:inset-x-auto sm:-bottom-8 sm:left-6 sm:w-72" />
                  </PhotoStage>
                }
              />

              <FeatureRow
                flip
                id="analytics"
                title="See how your posts are doing"
                description="Review post performance in the analytics dashboard and reports."
                points={['Filter by date and platform', 'Spot failed posts and try them again']}
                visual={
                  <div className="relative contour-panel rounded-2xl px-3 pb-24 pt-8 sm:py-14 sm:pl-8 sm:pr-32">
                    <AnalyticsCard />
                    <StatusList className="absolute bottom-5 right-3 flex-row sm:bottom-auto sm:right-4 sm:top-1/2 sm:-translate-y-1/2 sm:flex-col" />
                  </div>
                }
              />

              <FeatureRow
                id="reviews"
                title="Ask your customers for a review"
                description="Keep your customers, message templates and review campaigns together, and send review requests by email."
                visual={
                  <PhotoStage photo="1790750541233-3481ce66fbb9" alt="A smiling cafe owner in a checked apron" position="object-[50%_30%]">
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
