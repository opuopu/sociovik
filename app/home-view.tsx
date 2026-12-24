'use client';

import Link from 'next/link';
import Image from 'next/image';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Button } from '@/components/ui/button';
import { Reveal } from '@/components/ux/reveal';
import { ClosingCta, FeatureRow, PANEL_TONES, PhotoStage, Wrap, photoUrl } from '@/components/marketing/sections';
import { PlatformMark, type PlatformKey } from '@/components/marketing/platforms';
import {
  AnalyticsCard, ApprovalCard, ApprovedChip, ComposeCard, PostCard,
  ScheduleChip, StatusList, WeekCalendar,
} from '@/components/marketing/mockups';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';

const platforms: { key: PlatformKey; name: string }[] = [
  { key: 'facebook', name: 'Facebook' },
  { key: 'instagram', name: 'Instagram' },
  { key: 'youtube', name: 'YouTube' },
  { key: 'telegram', name: 'Telegram' },
];

const steps = [
  { step: '1', title: 'Connect one brand', description: 'Choose a workspace and link the social accounts you manage.' },
  { step: '2', title: 'Draft your post', description: 'Write the caption or start with an AI draft. Add your image and invite a reviewer if you need one.' },
  { step: '3', title: 'Schedule and check', description: 'Pick a time, check the publishing status afterward and review the results in your report.' },
];

const audiences = [
  { title: 'Social media tools for creators', text: 'Turn one shoot into a teaser, a release announcement and a follow-up. Give each post its own caption and time slot.' },
  { title: 'Social media scheduling for small businesses', text: 'Schedule your weekend offer before Friday gets busy. Let the posts go out while you look after customers.' },
  { title: 'Social media management for agencies', text: 'Give each client a workspace. As your team grows, choose who can draft, review and publish for each brand.' },
];

const faqs = [
  { q: 'How do I schedule social media posts in advance?', a: 'Select the account, add your caption and media, then choose a future date and time. Check the calendar to make sure the post appears under the right brand.' },
  { q: 'Can clients approve social media posts before publishing?', a: 'Yes. On plans with client review, invite a client to their workspace. They can approve the draft or request edits in the review queue.' },
  { q: 'Which social networks does SocioVik support?', a: 'Connect Facebook, Instagram, YouTube and Telegram. Check the publishing options for your selected account before planning a specific format.' },
  { q: 'How do I track social media performance?', a: 'Open analytics, choose a date range and filter by platform. Compare similar posts over the same period. Check failed posts separately so a publishing issue doesn’t skew your conclusions.' },
];

const TRIAL_NOTE = '14-day free trial · No credit card required · Prices include 18% GST';

export function HomeView() {
  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content">
        {/* Hero: the photo runs behind the text and fades into the white page. */}
        <section className="on-dark relative isolate overflow-hidden bg-sidebar pt-[100px] text-white lg:bg-transparent">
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
                <h1 className="text-4xl font-medium leading-[1.12] sm:text-5xl xl:text-6xl">
                  Social Media Management Tool for Creators and Agencies
                </h1>
                <p className="mt-6 max-w-md text-lg font-medium leading-relaxed">
                  Plan a week of posts. See which are ready, which need a client’s approval and which are already live. SocioVik keeps each brand’s calendar, drafts and results together.
                </p>
                <div className="mt-9 flex flex-col gap-3 sm:flex-row">
                  <Button size="lg" asChild>
                    <Link href="/signup">
                      Start Free Trial <ArrowRight className="ml-2 h-4 w-4" />
                    </Link>
                  </Button>
                  <Button size="lg" variant="secondary" asChild>
                    <Link href="/pricing">View pricing</Link>
                  </Button>
                </div>
                <p className="mt-4 max-w-md text-sm">{TRIAL_NOTE}</p>
              </div>
            </Wrap>
          </div>
        </section>

        {/* Platforms */}
        <section aria-label="Supported social networks" className="border-b py-10">
          <Wrap className="flex flex-col gap-6 xl:flex-row xl:items-center xl:justify-between">
            <p className="text-lg font-semibold">Connect Facebook, Instagram, YouTube and Telegram</p>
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

        {/* Opening scenario */}
        <section className="pt-20 sm:pt-28">
          <Wrap className="grid gap-8 lg:grid-cols-12 lg:gap-16">
            <Reveal className="lg:col-span-5">
              <h2 className="text-3xl font-bold leading-tight sm:text-4xl">The launch moves to Friday. Three posts still say Tuesday.</h2>
            </Reveal>
            <Reveal delay={120} className="space-y-5 text-base leading-relaxed sm:text-lg lg:col-span-7">
              <p>One date is in the caption. Another is on the artwork. The third is in a reminder scheduled for tonight.</p>
              <p>Open your social media calendar to find the posts that need attention. Update the details, get the revised drafts approved and move them to Friday. Then check the rest of the week for anything you missed.</p>
            </Reveal>
          </Wrap>
        </section>

        {/* Features: the pictures follow one post through the product. */}
        <section id="features" className="scroll-mt-[100px] py-20 sm:py-28">
          <Wrap>
            <Reveal className="mx-auto max-w-3xl text-center">
              <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:text-5xl">
                One social media management tool, from first draft to final report
              </h2>
            </Reveal>

            <div className="mt-16 space-y-24 sm:mt-20 lg:space-y-32">
              <FeatureRow
                id="create"
                title="Turn a brief into a first draft"
                description="Give the AI caption generator a product, an audience and a tone. Then add the detail a customer would ask about, like whether the jacket has inside pockets or when the bakery takes its last order."
                visual={
                  <PhotoStage photo="1515378791036-0648a3ef77b2" alt="Hands typing on a laptop at a wooden desk" position="object-[35%_50%] sm:object-center" tone="lavender">
                    <ComposeCard className="absolute inset-x-4 bottom-4 sm:inset-x-auto sm:-bottom-8 sm:right-6 sm:w-80" />
                  </PhotoStage>
                }
              />

              <FeatureRow
                flip
                id="schedule"
                title="Spot gaps in your schedule"
                description="Use the social media scheduler to map out the month. Switch to the weekly view to catch two posts competing for the same hour or a launch day with nothing planned."
                visual={
                  <div className={cn('rounded-2xl px-3 py-8 sm:px-10 sm:py-14', PANEL_TONES.aqua)}>
                    <WeekCalendar />
                  </div>
                }
              />

              <FeatureRow
                id="approvals"
                title="Keep feedback with the draft"
                description="With SocioVik’s social media approval workflow, clients can approve a draft or request changes in one queue. Your team can see what’s ready without scrolling through a group chat."
                visual={
                  <PhotoStage photo="1752650732713-44ea50ef8bba" alt="Two colleagues looking at a phone beside a laptop" position="object-[45%_50%] sm:object-center" tone="salmon">
                    <ApprovalCard className="absolute inset-x-4 bottom-4 sm:inset-x-auto sm:-bottom-8 sm:left-6 sm:w-72" />
                  </PhotoStage>
                }
              />

              <FeatureRow
                flip
                id="analytics"
                title="Find the posts worth repeating"
                description="Filter social media analytics by platform and date. Compare posts from the same campaign, then use what you learn to choose next week’s topic."
                visual={
                  <div className={cn('relative rounded-2xl px-3 pb-24 pt-8 sm:py-14 sm:pl-8 sm:pr-32', PANEL_TONES.pink)}>
                    <AnalyticsCard />
                    <StatusList className="absolute bottom-5 right-3 flex-row sm:bottom-auto sm:right-4 sm:top-1/2 sm:-translate-y-1/2 sm:flex-col" />
                  </div>
                }
              />
            </div>
          </Wrap>
        </section>

        {/* Who it is for */}
        <section className="bg-muted py-20 sm:py-28">
          <Wrap className="grid gap-12 lg:grid-cols-12 lg:gap-16">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:sticky lg:top-[148px] lg:col-span-4 lg:self-start">How do you run your social accounts?</h2>
            <div className="lg:col-span-8">
              <ul className="divide-y border-b">
                {audiences.map((a) => (
                  <li key={a.title} className="py-6 first:pt-0">
                    <Reveal className="grid gap-2 sm:grid-cols-[14rem_1fr] sm:gap-8">
                      <span className="text-lg font-semibold">{a.title}</span>
                      <span className="text-base leading-relaxed text-muted-foreground sm:text-lg">{a.text}</span>
                    </Reveal>
                  </li>
                ))}
              </ul>
              <div className="mt-10 grid gap-10 md:grid-cols-2">
                <Reveal>
                  <h3 className="text-xl font-bold">One campaign, two markets</h3>
                  <p className="mt-3 text-base leading-relaxed text-muted-foreground">Launching in India and the United States? Give each market its own caption, currency and launch time. When you manage multiple social media accounts, check the destination and local launch time together before you schedule.</p>
                </Reveal>
                <Reveal delay={120}>
                  <h3 className="text-xl font-bold">Make the next client meeting easier</h3>
                  <p className="mt-3 text-base leading-relaxed text-muted-foreground">Keep social media reporting for clients focused on the decision ahead. If a client wants to know which launch post to promote, compare the results for that week on the same network. Show which post met the campaign goal and why you’d back it.</p>
                </Reveal>
              </div>
            </div>
          </Wrap>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="scroll-mt-[100px] py-20 sm:py-28">
          <Wrap>
            <Reveal stagger className="[--stagger-step:100ms]">
              <h2 className="text-3xl font-bold leading-tight sm:text-4xl">How it works</h2>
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

        {/* Questions */}
        <section id="faq" className="scroll-mt-[100px] bg-muted py-20 sm:py-28">
          <Wrap className="grid gap-12 lg:grid-cols-12 lg:gap-16">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:col-span-4">Frequently asked questions</h2>
            <div className="divide-y lg:col-span-8">
              {faqs.map((f) => (
                <Reveal key={f.q} className="py-6 first:pt-0 last:pb-0">
                  <h3 className="text-xl font-bold">{f.q}</h3>
                  <p className="mt-2 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">{f.a}</p>
                </Reveal>
              ))}
            </div>
          </Wrap>
        </section>

        <div className="pt-20 sm:pt-28">
          <ClosingCta
            tone="yellow"
            title="Put next week’s posts on the calendar"
            text="Start with one brand and a post you already have in mind. Write the caption, choose your time and see how it fits alongside the rest of your week."
            actions={
              <Button size="lg" asChild>
                <Link href="/signup">Start Free Trial <ArrowRight className="ml-2 h-4 w-4" /></Link>
              </Button>
            }
            note={TRIAL_NOTE}
            visual={<PostCard published className="absolute right-12 top-14 hidden w-72 lg:block xl:right-24 xl:w-80" />}
          />
        </div>
      </main>

      <Footer />
    </div>
  );
}
