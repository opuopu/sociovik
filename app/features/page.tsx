import type { Metadata } from 'next';
import Link from 'next/link';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { ClosingCta, PageHero, Wrap } from '@/components/marketing/sections';
import { TrialActions } from '@/components/marketing/marketing-page';
import { focusOnLight } from '@/components/shell/nav-link';
import { featureHref, PRODUCTS, SOLUTIONS } from '@/lib/marketing-pages';
import { cn } from '@/lib/utils';

export const metadata: Metadata = {
  title: 'Features',
  description: 'Scheduling, social inbox, analytics, AI content, approvals and client workspaces in SocioVik.',
};

const groups = [
  { title: 'Products', pages: PRODUCTS },
  { title: 'Solutions', pages: SOLUTIONS },
];

export default function FeaturesPage() {
  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content">
        <PageHero title="All features" lead="What you can do in SocioVik, from the first draft to the report." compact />

        {groups.map((group) => (
          <section key={group.title} className="pt-16 last-of-type:pb-20 sm:pt-20 sm:last-of-type:pb-28">
            <Wrap>
              <h2 className="text-2xl font-bold sm:text-3xl">{group.title}</h2>
              <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {group.pages.map((page) => (
                  <li key={page.slug}>
                    <Link href={featureHref(page)} className={cn('flex h-full flex-col rounded-lg border p-5 transition-colors hover:border-foreground', focusOnLight)}>
                      <span className={cn('flex h-9 w-9 items-center justify-center rounded-full', page.color)}>
                        <page.icon className="h-[18px] w-[18px]" aria-hidden="true" />
                      </span>
                      <span className="mt-4 text-lg font-bold">{page.label}</span>
                      <span className="mt-1 text-sm leading-snug text-muted-foreground">{page.text}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Wrap>
          </section>
        ))}

        <ClosingCta title="Try SocioVik" text="Start your 14-day free trial, or ask us for a demo first." actions={<TrialActions />} />
      </main>

      <Footer />
    </div>
  );
}
