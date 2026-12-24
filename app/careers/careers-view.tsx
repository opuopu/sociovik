'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { CmsContent } from '@/lib/cms-server';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Reveal } from '@/components/ux/reveal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHero, Wrap } from '@/components/marketing/sections';
import { Clock, MapPin } from 'lucide-react';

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

const work = [
  { title: 'Product and design', text: 'Make the difference between a draft and an approved post clear at a glance.' },
  { title: 'Engineering', text: 'Help teams understand what happened when a scheduled post fails and what they can do next.' },
  { title: 'Customer support', text: 'Turn a confusing error into a useful answer and bring recurring questions back to the product team.' },
  { title: 'Marketing', text: 'Show how a real campaign comes together, from the first brief to the client report.' },
];

const questions = [
  { q: 'Where can I work from?', a: 'Check the location and work arrangement in each listing before applying.' },
  { q: 'Can I share client work?', a: 'Only share work you have permission to show. Remove private information or describe your contribution without naming the client.' },
];

export function CareersView({ cms }: { cms: CmsContent }) {
  const openings = cmsPositions(cms.positions);
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const shown = term
    ? openings.filter((job) => [job.title, job.department, job.location, job.type].some((f) => f?.toLowerCase().includes(term)))
    : openings;
  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content">
        <PageHero
          title="SocioVik Careers"
          lead="When a post fails at 9 am, the person who scheduled it needs two answers. What went wrong? How do I fix it?"
          photo={{ id: '1522071820081-009f0129c71c', alt: 'People working on laptops around a wooden table', position: 'object-[50%_40%]' }}
        >
          <p className="mt-4 max-w-xl text-base leading-relaxed text-sidebar-foreground">
            If you like turning moments like that into clear, useful software, you’ll understand the work we do at SocioVik.
          </p>
          <Button size="lg" variant="secondary" className="mt-8" asChild>
            <a href="#open-roles">View Open Roles</a>
          </Button>
        </PageHero>

        <section className="py-16 sm:py-24">
          <Wrap className="grid gap-8 lg:grid-cols-12 lg:gap-16">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:col-span-4">The work you could do here</h2>
            <ul className="divide-y border-y lg:col-span-8">
              {work.map((w) => (
                <li key={w.title} className="grid gap-1 py-5 sm:grid-cols-[14rem_1fr] sm:gap-8">
                  <span className="text-lg font-semibold">{w.title}</span>
                  <span className="text-base leading-relaxed text-muted-foreground">{w.text}</span>
                </li>
              ))}
            </ul>
          </Wrap>
        </section>

        <section className="bg-muted py-16 sm:py-24">
          <Wrap className="grid gap-8 lg:grid-cols-12 lg:gap-16">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:col-span-4">What we look for</h2>
            <p className="text-lg leading-relaxed lg:col-span-8">
              Tell us about a problem you noticed, a choice you made and what happened afterward. A sketch, a short write-up or a working example can tell us as much as a polished portfolio.
            </p>
          </Wrap>
        </section>

        <section id="open-roles" className="scroll-mt-[100px] py-16 sm:py-24">
          <Wrap className="grid gap-8 lg:grid-cols-12 lg:gap-16">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:col-span-4">Open roles</h2>
            <div className="lg:col-span-8">
              {openings.length === 0 ? (
                <Reveal>
                  <p className="text-lg text-muted-foreground">No open roles are listed right now. Check back here for new opportunities.</p>
                </Reveal>
              ) : (
                <>
                  <Input
                    type="search"
                    aria-label="Search by job title or skill"
                    placeholder="Search by job title or skill"
                    className="mb-6 h-12"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <ul className="divide-y divide-border border-y border-border">
                    {shown.map((job) => (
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
                </>
              )}
              <p className="mt-6 text-base text-muted-foreground">
                Questions about a role? Email <a href="mailto:hello@sociovik.com" className="font-semibold text-primary underline underline-offset-4">hello@sociovik.com</a> and put the job title in the subject line.
              </p>
            </div>
          </Wrap>
        </section>

        <section className="bg-muted py-16 sm:py-24">
          <Wrap className="grid gap-8 lg:grid-cols-12 lg:gap-16">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:col-span-4">Before you apply</h2>
            <div className="divide-y lg:col-span-8">
              {questions.map((item) => (
                <Reveal key={item.q} className="py-6 first:pt-0 last:pb-0">
                  <h3 className="text-xl font-bold">{item.q}</h3>
                  <p className="mt-2 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">{item.a}</p>
                </Reveal>
              ))}
            </div>
          </Wrap>
        </section>

        <section className="py-16 sm:py-24">
          <Wrap>
            <Button size="lg" asChild>
              <a href="#open-roles">View Open Roles</a>
            </Button>
          </Wrap>
        </section>
      </main>

      <Footer />
    </div>
  );
}
