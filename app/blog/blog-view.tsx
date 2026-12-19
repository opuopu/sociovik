'use client';

import Link from 'next/link';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Reveal } from '@/components/ux/reveal';
import { Button } from '@/components/ui/button';
import { NextSteps, PageHero, Wrap, type NextStep } from '@/components/marketing/sections';
import type { CmsContent } from '@/lib/cms-server';
import { FileText, HelpCircle, Plug, Route } from 'lucide-react';

// Plain text only: non-strings are ignored and the value is rendered as a text node.
function cmsText(v: unknown, max = 300): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
}

const nextSteps: NextStep[] = [
  { href: '/#how-it-works', icon: Route, title: 'How it works', text: 'Three steps from setup to published posts.' },
  { href: '/integrations', icon: Plug, title: 'Integrations', text: 'The AI tools and social platforms SocioVik works with.' },
  { href: '/faq', icon: HelpCircle, title: 'FAQ', text: 'Answers about tokens, plans, billing and privacy.' },
];

export function BlogView({ cms }: { cms: CmsContent }) {
  const heading = cmsText(cms.heading, 120);
  const subheading = cmsText(cms.subheading, 300);

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content">
        <PageHero
          title={heading ?? 'Blog'}
          lead={subheading}
          photo={{ id: '1499750310107-5fef28a66643', alt: 'A laptop, a coffee mug and a notebook on a wooden desk', position: 'object-[50%_65%]' }}
        />

        <section className="py-16 sm:py-24">
          <Wrap>
            <Reveal className="flex flex-col items-start gap-6 sm:flex-row sm:items-center sm:gap-8">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
                <FileText className="h-9 w-9" aria-hidden="true" />
              </div>
              <div className="flex-1">
                <h2 className="text-2xl font-bold sm:text-3xl">No articles yet</h2>
                <p className="mt-2 text-lg text-muted-foreground">There are no published articles at the moment.</p>
              </div>
              <Button variant="outline" size="lg" asChild>
                <Link href="/">Back to home</Link>
              </Button>
            </Reveal>
          </Wrap>
        </section>

        <NextSteps title="Get to know SocioVik" steps={nextSteps} />
      </main>

      <Footer />
    </div>
  );
}
