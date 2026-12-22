'use client';

import Link from 'next/link';
import Image from 'next/image';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Button } from '@/components/ui/button';
import { Reveal } from '@/components/ux/reveal';
import { ClosingCta, PageHero, Wrap, photoUrl } from '@/components/marketing/sections';
import { ArrowRight } from 'lucide-react';

const values = [
  { title: 'Keep the writer in charge', description: 'AI can suggest a starting line. You decide whether it sounds like your brand.' },
  { title: 'Make the next step obvious', description: 'A reviewer should know what needs a decision. A publisher should know which version is ready.' },
  { title: 'Respect the boundaries between brands', description: 'A client should be able to review their campaign without sorting through another client’s work. That’s why workspaces and roles matter to us.' },
];

const TRIAL_NOTE = '14-day free trial · Credit card required · Paid plans renew automatically.';

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content">
        {/* The photo sits half on the teal and half on the page. */}
        <PageHero
          title="About SocioVik"
          aside={
            <div>
              <p className="text-lg leading-relaxed text-sidebar-foreground">
                A post can take ten minutes to write and a day to get approved. We build tools for everything that happens between those two moments.
              </p>
              <Button size="lg" className="mt-8" asChild>
                <Link href="/signup">Start your free trial <ArrowRight className="ml-2 h-4 w-4" /></Link>
              </Button>
              <p className="mt-3 text-sm text-sidebar-foreground">{TRIAL_NOTE}</p>
            </div>
          }
          overlap="deep"
        />
        <section>
          <Wrap className="relative z-10 -mt-28 sm:-mt-40 lg:-mt-56">
            <div className="animate-fade-up relative aspect-[4/3] overflow-hidden rounded-2xl bg-muted shadow-float sm:aspect-[2/1]">
              <Image
                src={photoUrl('1557804506-669a67965ba0', 2000)}
                alt="A group planning at a whiteboard covered in sticky notes"
                fill
                priority
                sizes="(min-width: 1280px) 1216px, 100vw"
                className="photo-settle object-cover object-[50%_70%]"
              />
            </div>
          </Wrap>
        </section>

        <section className="py-20 sm:py-28">
          <Wrap className="grid gap-12 lg:grid-cols-12 lg:gap-16">
            <div className="space-y-12 lg:col-span-5">
              <Reveal>
                <h2 className="text-3xl font-bold leading-tight sm:text-4xl">Who’s behind SocioVik?</h2>
                <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
                  SocioVik is owned and operated by Edworld Advertising Private Limited, based in Gurugram, Haryana, India. Edwin Philips is our founder and CEO.
                </p>
              </Reveal>
            </div>
            <Reveal delay={120} className="lg:col-span-7">
              <h2 className="text-3xl font-bold leading-tight sm:text-4xl">Why we built SocioVik</h2>
              <div className="mt-4 space-y-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
                <p>A creator may write, edit and publish every post alone. An agency might pass the same draft between a writer, a designer, an account lead and a client.</p>
                <p>At publishing time, everyone needs the same answer. Which version did we approve?</p>
                <p>SocioVik brings the draft, the decision and the publishing schedule into one workspace. After the post goes live, you can see how it performed.</p>
              </div>
            </Reveal>
          </Wrap>
        </section>

        <section className="bg-muted py-20 sm:py-28">
          <Wrap className="grid gap-12 lg:grid-cols-12 lg:gap-16">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:sticky lg:top-28 lg:col-span-4 lg:self-start">What guides our decisions</h2>
            <div className="divide-y lg:col-span-8">
              {values.map((v) => (
                <Reveal key={v.title} className="grid gap-2 py-8 first:pt-0 last:pb-0 sm:grid-cols-[14rem_1fr] sm:gap-8">
                  <h3 className="text-xl font-bold">{v.title}</h3>
                  <p className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">{v.description}</p>
                </Reveal>
              ))}
            </div>
          </Wrap>
        </section>

        <section className="py-20 sm:py-28">
          <Wrap className="grid gap-8 lg:grid-cols-12 lg:gap-16">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:col-span-4">The people behind the posts</h2>
            <Reveal className="space-y-4 text-base leading-relaxed text-muted-foreground sm:text-lg lg:col-span-8">
              <p>We design for the founder writing between orders, the creator planning a release and the agency running campaigns across cities and time zones.</p>
              <p>If you care about the details that make their work easier, <Link href="/careers" className="font-semibold text-primary underline underline-offset-4">explore careers at SocioVik</Link>.</p>
            </Reveal>
          </Wrap>
        </section>

        <div className="pt-4">
          <ClosingCta
            title="See how it fits your day"
            text="Bring a draft you’re working on and plan its next step in SocioVik."
            actions={
              <Button size="lg" asChild>
                <Link href="/signup">Start your free trial <ArrowRight className="ml-2 h-4 w-4" /></Link>
              </Button>
            }
            note={TRIAL_NOTE}
          />
        </div>
      </main>

      <Footer />
    </div>
  );
}
