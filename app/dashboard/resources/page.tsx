'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { CalendarClock, ExternalLink, Lightbulb, PlayCircle, Search, Users } from 'lucide-react';
import { HELP_ARTICLES, HELP_AREAS, searchArticles } from '@/lib/help-articles';
import { LIVE_TRAINING_HREF, VIDEO_TUTORIALS, WEBINARS, type ResourceLink } from '@/lib/resources';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState } from '@/components/ux/states';
import { FeatureRequestButton } from '@/components/feature-request-dialog';

function LinkList({ items, empty, icon: Icon }: { items: ResourceLink[]; empty: string; icon: typeof PlayCircle }) {
  if (items.length === 0) return <p className="px-5 py-6 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y divide-border/70">
      {items.map((item) => (
        <li key={item.url}>
          <a
            href={item.url} target="_blank" rel="noopener noreferrer"
            className="flex items-start gap-3 px-5 py-4 transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
          >
            <Icon className="mt-0.5 h-5 w-5 flex-shrink-0 text-primary" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-foreground">{item.title}</span>
              <span className="block text-sm text-muted-foreground">{item.description}</span>
              {item.startsAt && (
                <span className="mt-1 block text-xs text-muted-foreground">
                  {new Date(item.startsAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                </span>
              )}
            </span>
            <ExternalLink className="mt-1 h-4 w-4 flex-shrink-0 text-muted-foreground" aria-label="Opens in a new tab" />
          </a>
        </li>
      ))}
    </ul>
  );
}

export default function ResourcesPage() {
  const [text, setText] = useState('');
  const results = useMemo(() => searchArticles(HELP_ARTICLES, text), [text]);
  const searching = text.trim() !== '';
  const groups = HELP_AREAS
    .map((area) => ({ ...area, articles: results.filter((a) => a.area === area.id) }))
    .filter((g) => g.articles.length > 0);

  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Resources"
        description="Short guides, videos and live help for using SocioVik."
        actions={
          <FeatureRequestButton variant="outline" size="default" className="">
            <Lightbulb className="mr-1.5 h-4 w-4" aria-hidden="true" /> Request a feature
          </FeatureRequestButton>
        }
      />

      <div className="relative mb-6 max-w-xl">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          type="search" value={text} onChange={(e) => setText(e.target.value)}
          aria-label="Search help articles" placeholder="Search help, for example “queue” or “invite”"
          className="h-11 pl-9"
        />
      </div>
      <p className="sr-only" role="status">{results.length} {results.length === 1 ? 'article' : 'articles'} found</p>

      <section aria-labelledby="help-heading" className="mb-10">
        <h2 id="help-heading" className="mb-4 text-lg font-semibold text-foreground">Help articles</h2>
        {groups.length === 0 ? (
          <Card><CardContent className="p-0"><EmptyState icon={Search} title="No articles match your search." description="Try fewer or simpler words." /></CardContent></Card>
        ) : (
          <div className="space-y-6">
            {groups.map((group) => (
              <div key={group.id}>
                <h3 className="mb-2 text-sm font-semibold text-muted-foreground">{group.label}</h3>
                <Card>
                  <CardContent className="p-0">
                    <Accordion type="multiple" defaultValue={searching ? group.articles.map((a) => a.id) : []} key={searching ? text : 'all'}>
                      {group.articles.map((a) => (
                        <AccordionItem key={a.id} value={a.id} className="px-5">
                          <AccordionTrigger className="text-left text-sm font-semibold">
                            <span>
                              {a.title}
                              <span className="mt-0.5 block text-sm font-normal text-muted-foreground">{a.summary}</span>
                            </span>
                          </AccordionTrigger>
                          <AccordionContent>
                            <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-foreground">
                              {a.steps.map((step) => <li key={step}>{step}</li>)}
                            </ol>
                            {a.href && (
                              <Button asChild variant="outline" size="sm" className="mt-4">
                                <Link href={a.href}>Open this page</Link>
                              </Button>
                            )}
                          </AccordionContent>
                        </AccordionItem>
                      ))}
                    </Accordion>
                  </CardContent>
                </Card>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* A list with nothing in it is not shown. */}
      {(VIDEO_TUTORIALS.length > 0 || WEBINARS.length > 0) && (
      <div className={`grid gap-6 ${VIDEO_TUTORIALS.length > 0 && WEBINARS.length > 0 ? 'lg:grid-cols-2' : ''}`}>
        {VIDEO_TUTORIALS.length > 0 && (
        <section aria-labelledby="video-heading">
          <h2 id="video-heading" className="mb-3 text-lg font-semibold text-foreground">Video tutorials</h2>
          <Card><CardContent className="p-0">
            <LinkList items={VIDEO_TUTORIALS} icon={PlayCircle} empty="No videos yet. We will add them here as they are ready." />
          </CardContent></Card>
        </section>
        )}
        {WEBINARS.length > 0 && (
        <section aria-labelledby="webinar-heading">
          <h2 id="webinar-heading" className="mb-3 text-lg font-semibold text-foreground">Webinars</h2>
          <Card><CardContent className="p-0">
            <LinkList items={WEBINARS} icon={CalendarClock} empty="No webinars planned yet." />
          </CardContent></Card>
        </section>
        )}
      </div>
      )}

      <section aria-labelledby="training-heading" className="mt-6">
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
            <div className="flex min-w-0 items-start gap-3">
              <Users className="mt-0.5 h-5 w-5 flex-shrink-0 text-primary" aria-hidden="true" />
              <div>
                <h2 id="training-heading" className="text-base font-semibold text-foreground">Book a live training</h2>
                <p className="text-sm text-muted-foreground">Pick a time and we will walk you and your team through the app.</p>
              </div>
            </div>
            <Button asChild><Link href={LIVE_TRAINING_HREF}>Book a session</Link></Button>
          </CardContent>
        </Card>
      </section>
    </PageContainer>
  );
}
