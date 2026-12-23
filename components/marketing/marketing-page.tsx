import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Button } from '@/components/ui/button';
import { Reveal } from '@/components/ux/reveal';
import { ClosingCta, NextSteps, PageHero, Wrap } from '@/components/marketing/sections';
import { FEATURE_PAGES, featureHref, type MarketingPage } from '@/lib/marketing-pages';

export function TrialActions() {
  return (
    <>
      <Button size="lg" asChild>
        <Link href="/signup">Start your free trial <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" /></Link>
      </Button>
      <Button size="lg" variant="outline" asChild>
        <Link href="/request-demo">Request a demo</Link>
      </Button>
    </>
  );
}

/** One feature or industry page. */
export function MarketingDetail({ page }: { page: MarketingPage }) {
  const uses = FEATURE_PAGES.filter((feature) => page.uses.includes(feature.slug));
  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content">
        <PageHero title={page.title} lead={page.intro} compact />

        <section className="py-16 sm:py-24">
          <Wrap>
            <Reveal>
              <h2 className="text-2xl font-bold sm:text-3xl">What you can do</h2>
            </Reveal>
            <Reveal stagger className="mt-8 grid gap-5 [--stagger-step:80ms] sm:grid-cols-2 lg:grid-cols-3">
              {page.benefits.map((benefit) => (
                <div key={benefit.title} className="rounded-xl border bg-card p-6">
                  <h3 className="text-lg font-semibold">{benefit.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{benefit.text}</p>
                </div>
              ))}
            </Reveal>
          </Wrap>
        </section>

        <NextSteps
          title="SocioVik features behind it"
          steps={uses.map((feature) => ({ href: featureHref(feature), title: feature.label, text: feature.text }))}
        />

        <div className="pt-20 sm:pt-28">
          <ClosingCta title="Try it with your own accounts" text="Start your 14-day free trial, or ask us for a demo first." actions={<TrialActions />} />
        </div>
      </main>

      <Footer />
    </div>
  );
}
