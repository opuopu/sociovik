'use client';

import Link from 'next/link';
import type { CmsContent } from '@/lib/cms-server';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Reveal } from '@/components/ux/reveal';
import { Button } from '@/components/ui/button';
import { NextSteps, PageHero, Wrap, type NextStep } from '@/components/marketing/sections';
import { Briefcase, Clock, LayoutGrid, MapPin, Plug, Users } from 'lucide-react';

// Plain text only: non-strings are ignored and the value is rendered as a text node.
function cmsText(v: unknown, max = 300): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
}

interface Position { title: string; department: string | null; location: string | null; type: string | null }

function cmsPositions(v: unknown): Position[] {
  if (!Array.isArray(v)) return [];
  const out: Position[] = [];
  for (const item of v.slice(0, 50)) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const title = cmsText(o.title, 120);
    if (!title) continue;
    out.push({ title, department: cmsText(o.department, 80), location: cmsText(o.location, 80), type: cmsText(o.type, 40) });
  }
  return out;
}

const nextSteps: NextStep[] = [
  { href: '/about', icon: Users, title: 'About us', text: 'What we believe and what drives us.' },
  { href: '/#features', icon: LayoutGrid, title: 'Features', text: 'See what SocioVik does, from first prompt to published post.' },
  { href: '/integrations', icon: Plug, title: 'Integrations', text: 'The AI tools and social platforms SocioVik works with.' },
];

export function CareersView({ cms }: { cms: CmsContent }) {
  const heading = cmsText(cms.heading, 120);
  const subheading = cmsText(cms.subheading, 300);
  const openings = cmsPositions(cms.positions);
  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content">
        <PageHero
          title={heading ?? 'Careers'}
          lead={subheading}
          photo={{ id: '1522071820081-009f0129c71c', alt: 'People working on laptops around a wooden table', position: 'object-[50%_40%]' }}
        />

        <section className="py-16 sm:py-24">
          <Wrap className="grid gap-8 lg:grid-cols-12 lg:gap-16">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:col-span-4">Open positions</h2>
            <div className="lg:col-span-8">
              {openings.length === 0 ? (
                <Reveal className="flex flex-col items-start gap-6 sm:flex-row sm:items-center">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
                    <Briefcase className="h-8 w-8" aria-hidden="true" />
                  </div>
                  <p className="flex-1 text-lg text-muted-foreground">There are no open positions listed at the moment.</p>
                  <Button variant="outline" size="lg" asChild>
                    <Link href="/contact">Contact us</Link>
                  </Button>
                </Reveal>
              ) : (
                <ul className="divide-y divide-border border-y border-border">
                  {openings.map((job) => (
                    <li key={job.title} className="py-5">
                      <h3 className="text-lg font-semibold text-foreground">{job.title}</h3>
                      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1">
                        {job.department && <span className="text-sm text-muted-foreground">{job.department}</span>}
                        {job.location && (
                          <span className="flex items-center gap-1.5 text-sm text-muted-foreground"><MapPin className="h-3.5 w-3.5" aria-hidden="true" />{job.location}</span>
                        )}
                        {job.type && (
                          <span className="flex items-center gap-1.5 text-sm text-muted-foreground"><Clock className="h-3.5 w-3.5" aria-hidden="true" />{job.type}</span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Wrap>
        </section>

        <NextSteps title="Get to know SocioVik" steps={nextSteps} />
      </main>

      <Footer />
    </div>
  );
}
