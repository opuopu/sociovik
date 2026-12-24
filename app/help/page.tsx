'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Reveal } from '@/components/ux/reveal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHero, Wrap } from '@/components/marketing/sections';
import { Search } from 'lucide-react';

interface Answer {
  q: string;
  a?: string;
  steps?: string[];
}

const tasks = [
  { title: 'Getting started', text: 'Set up a workspace and connect your first account.' },
  { title: 'AI content', text: 'Write a prompt, adjust the tone and check your output.' },
  { title: 'Scheduling and publishing', text: 'Plan a post, check its status or fix a failure.' },
  { title: 'Teams and approvals', text: 'Invite a reviewer and handle changes.' },
  { title: 'Analytics', text: 'Compare posts by date and network.' },
  { title: 'Plans and billing', text: 'Manage renewals, cancellations and billing issues.' },
  { title: 'Privacy and access', text: 'Disconnect a profile or request your data.' },
];

const answers: Answer[] = [
  {
    q: 'How do I connect a social account?',
    a: 'Open Social Accounts in the workspace for that brand. Choose the network, sign in on the network’s own screen and review the permissions. Confirm that the correct profile appears in your workspace.',
  },
  {
    q: 'How do I get a better AI caption?',
    a: 'Include the audience, offer, network and tone in your prompt. Try “Write a warm Instagram caption for a Bengaluru bakery taking Saturday preorders. Mention pickup before noon and end with a question.” Verify the offer and pickup time before publishing.',
  },
  {
    q: 'Why didn’t my scheduled post publish?',
    steps: [
      'Check the destination profile on the network first. If the post is already live, avoid sending it again.',
      'Check whether the post is pending review, scheduled for a later time or marked as failed.',
      'Read any error message. Check the account connection and the media format.',
      'Correct the issue and retry once. If it still fails, send support the error, network, scheduled time and time zone.',
    ],
  },
  {
    q: 'How do I get a client’s approval?',
    a: 'On a plan with client review, invite the reviewer to the correct workspace. Send the draft for review. If they request changes, revise it and confirm approval before scheduling.',
  },
  {
    q: 'Why does my report show fewer posts than my calendar?',
    a: 'The calendar can include future posts. Match the workspace, network, date range and time zone, then compare published posts only. Check whether any are still awaiting approval or failed to publish.',
  },
  {
    q: 'Do I need a credit card for the free trial?',
    a: 'Yes. The trial lasts 14 days. A credit card is required. Paid subscriptions renew automatically each month or year, depending on your plan.',
  },
  {
    q: 'When does cancellation take effect?',
    a: 'To cancel, open Billing and submit a cancellation request. Cancellation takes effect at month-end. For questions about your next renewal or the last day of access, email support@sociovik.com.',
  },
  {
    q: 'Are subscription payments refundable?',
    a: 'Subscription payments are non-refundable except where applicable law requires otherwise. If you spot a duplicate or incorrect charge, email support@sociovik.com with your account email and order ID. Never send your full card number.',
  },
  {
    q: 'How do I disconnect an account?',
    a: 'Open Social Accounts and revoke access for the selected profile. Check upcoming posts for that profile. Disconnecting a network and deleting your SocioVik account are separate actions.',
  },
];

export default function HelpPage() {
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  // Match answers that contain every word typed; when none do, show those with any of the words.
  const words = query.trim().toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  const textOf = (x: (typeof answers)[number]) => [x.q, x.a ?? '', ...(x.steps ?? [])].join(' ').toLowerCase();
  const allWords = answers.filter((x) => words.every((w) => textOf(x).includes(w)));
  const shown = words.length === 0
    ? answers
    : allWords.length > 0 ? allWords : answers.filter((x) => words.some((w) => textOf(x).includes(w)));

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content">
        <PageHero
          title="SocioVik Help Center"
          lead="Find a quick fix for a failed post, connect a new account or check when your plan renews."
        >
          <form
            role="search"
            onSubmit={(e) => { e.preventDefault(); setQuery(input); }}
            className="mt-8 max-w-xl"
          >
            <label htmlFor="help-search" className="text-base font-semibold">Search help articles</label>
            <div className="mt-2 flex flex-col gap-3 sm:flex-row">
              <Input
                id="help-search"
                type="search"
                placeholder="Try “connect Instagram,” “failed post” or “cancel subscription.”"
                className="h-12 bg-white text-foreground"
                value={input}
                onChange={(e) => { setInput(e.target.value); if (!e.target.value.trim()) setQuery(''); }}
              />
              <Button type="submit" size="lg" variant="secondary">
                <Search className="mr-2 h-4 w-4" aria-hidden="true" /> Search
              </Button>
            </div>
          </form>
        </PageHero>

        <section className="py-16 sm:py-24">
          <Wrap className="grid gap-8 lg:grid-cols-12 lg:gap-16">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:col-span-4">Browse by task</h2>
            <ul className="divide-y border-y lg:col-span-8">
              {tasks.map((t) => (
                <li key={t.title} className="grid gap-1 py-5 sm:grid-cols-[16rem_1fr] sm:gap-8">
                  <span className="text-lg font-semibold">{t.title}</span>
                  <span className="text-base leading-relaxed text-muted-foreground">{t.text}</span>
                </li>
              ))}
            </ul>
          </Wrap>
        </section>

        <section id="answers" className="scroll-mt-[100px] bg-muted py-16 sm:py-24">
          <Wrap className="grid gap-8 lg:grid-cols-12 lg:gap-16">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:col-span-4">Quick answers</h2>
            <div className="divide-y lg:col-span-8" aria-live="polite">
              {shown.length === 0 ? (
                <p className="text-lg text-muted-foreground">
                  We couldn’t find a guide for that phrase. Try the network name or a shorter phrase such as “failed post.”
                </p>
              ) : (
                shown.map((x) => (
                  <Reveal key={x.q} className="py-6 first:pt-0 last:pb-0">
                    <h3 className="text-xl font-bold">{x.q}</h3>
                    {x.a && <p className="mt-2 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">{x.a}</p>}
                    {x.steps && (
                      <ol className="mt-2 max-w-2xl list-decimal space-y-2 pl-5 text-base leading-relaxed text-muted-foreground sm:text-lg">
                        {x.steps.map((s) => <li key={s}>{s}</li>)}
                      </ol>
                    )}
                  </Reveal>
                ))
              )}
            </div>
          </Wrap>
        </section>

        <section className="py-16 sm:py-24">
          <Wrap className="grid gap-8 lg:grid-cols-12 lg:gap-16">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:col-span-4">Still need help?</h2>
            <div className="lg:col-span-8">
              <p className="max-w-2xl text-lg leading-relaxed text-muted-foreground">
                Send the steps you tried and the exact message you saw. Remove any sensitive data from screenshots.
              </p>
              <Button size="lg" className="mt-6" asChild>
                <Link href="/contact">Contact Support</Link>
              </Button>
            </div>
          </Wrap>
        </section>
      </main>

      <Footer />
    </div>
  );
}
