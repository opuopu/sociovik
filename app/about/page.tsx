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
  {
    title: 'AI that saves real work',
    description: 'We use AI where it helps creators and marketers most, from the first draft to the picture that goes with it.',
  },
  {
    title: 'Creators come first',
    description: 'Everything we build starts with one question: does this genuinely help our users grow their audience?',
  },
  {
    title: 'Judged by results',
    description: 'We measure success by the engagement, reach and business growth our users achieve.',
  },
  {
    title: 'Built for India and beyond',
    description: 'Designed for creators and businesses everywhere, with support for the major social platforms.',
  },
];

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content">
        {/* The photo sits half on the teal and half on the page. */}
        <PageHero
          title="Social media tools for businesses of every size"
          aside={
            <p className="text-lg leading-relaxed text-sidebar-foreground">
              SocioVik was founded with a simple belief: every creator and business, regardless of size, deserves good social media tools. Writing with AI, scheduling, publishing and analytics all sit in one workspace.
            </p>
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
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:sticky lg:top-28 lg:col-span-4 lg:self-start">What drives us</h2>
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

        <ClosingCta
          title="Try SocioVik on the free plan"
          text="Create an account and get 150 tokens every day."
          actions={
            <Button size="lg" asChild>
              <Link href="/signup">Get started for free <ArrowRight className="ml-2 h-4 w-4" /></Link>
            </Button>
          }
        />
      </main>

      <Footer />
    </div>
  );
}
