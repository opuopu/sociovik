'use client';

import Link from 'next/link';
import Image from 'next/image';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Button } from '@/components/ui/button';
import { Reveal } from '@/components/ux/reveal';
import { ClosingCta, PageHero, Wrap, photoUrl } from '@/components/marketing/sections';
import { Zap, Target, Heart, Globe, ArrowRight } from 'lucide-react';

const values = [
  {
    icon: Zap,
    title: 'Innovation First',
    description: 'We push the boundaries of AI to deliver tools that give creators and marketers a real competitive edge.',
  },
  {
    icon: Heart,
    title: 'Creator-Centric',
    description: 'Everything we build starts with one question: does this genuinely help our users grow their audience?',
  },
  {
    icon: Target,
    title: 'Results-Driven',
    description: 'We measure success by the results our users achieve — engagement, reach, and real business growth.',
  },
  {
    icon: Globe,
    title: 'Built for India & Beyond',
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
          title="Empowering creators with the power of AI"
          aside={
            <p className="text-lg leading-relaxed text-sidebar-foreground">
              SocioVik was founded with a simple belief: every creator and business, regardless of size, deserves access to enterprise-grade social media tools. We combine cutting-edge AI with an intuitive platform to make that possible.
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
                <Reveal key={v.title} className="flex gap-5 py-8 first:pt-0 last:pb-0 sm:gap-8">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                    <v.icon className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold">{v.title}</h3>
                    <p className="mt-2 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">{v.description}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </Wrap>
        </section>

        <ClosingCta
          title="Ready to grow your social presence?"
          text="Create a free account and try SocioVik today."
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
