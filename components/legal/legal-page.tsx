'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { PageHero, Wrap } from '@/components/marketing/sections';
import { Reveal } from '@/components/ux/reveal';
import { cn } from '@/lib/utils';

export interface LegalSection {
  title: string;
  content: string;
}

interface LegalPageProps {
  title: string;
  updated: string;
  sections: LegalSection[];
  intro?: { title: string; content: string };
  children?: ReactNode;
}

const legalPages = [
  { href: '/terms', label: 'Terms' },
  { href: '/privacy', label: 'Privacy' },
  { href: '/refund', label: 'Refunds' },
  { href: '/shipping', label: 'Shipping' },
];

const sectionId = (title: string) => `section-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

export function LegalPage({ title, updated, sections, intro, children }: LegalPageProps) {
  const pathname = usePathname();
  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content">
        <PageHero compact title={title}>
          <p className="mt-4 text-sidebar-foreground">{updated}</p>
          <nav aria-label="Legal pages" className="mt-8 flex flex-wrap gap-1 sm:-ml-4">
            {legalPages.map((page) => {
              const active = pathname === page.href;
              return (
                <Link
                  key={page.href}
                  href={page.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-[2.5rem] items-center rounded-lg px-3 text-sm font-semibold transition-colors sm:px-4',
                    active ? 'bg-white text-foreground' : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-white'
                  )}
                >
                  {page.label}
                </Link>
              );
            })}
          </nav>
        </PageHero>

        <Wrap className="grid gap-16 pb-24 pt-12 sm:pt-16 lg:grid-cols-12">
          <aside className="hidden lg:col-span-4 lg:block">
            <nav aria-label="On this page" className="sticky top-24">
              <p className="mb-3 font-semibold">On this page</p>
              <ul className="border-l">
                {sections.map((section) => (
                  <li key={section.title}>
                    <a
                      href={`#${sectionId(section.title)}`}
                      className="-ml-px block border-l-2 border-transparent py-2 pl-4 text-sm text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
                    >
                      {section.title}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>
          <article className="min-w-0 max-w-[44rem] lg:col-span-8">
            {intro && (
              <Reveal>
                <div className="mb-12 border-l-4 border-primary pl-5">
                  <h2 className="mb-2 text-lg font-semibold text-foreground">{intro.title}</h2>
                  <p className="text-base leading-7 text-muted-foreground">{intro.content}</p>
                </div>
              </Reveal>
            )}
            <div className="space-y-10">
              {sections.map((section) => (
                <section key={section.title} id={sectionId(section.title)} className="scroll-mt-24">
                  <h2 className="mb-3 text-xl font-bold text-foreground">{section.title}</h2>
                  <p className="text-base leading-7 text-muted-foreground">{section.content}</p>
                </section>
              ))}
            </div>
            {children}
          </article>
        </Wrap>
      </main>

      <Footer />
    </div>
  );
}
