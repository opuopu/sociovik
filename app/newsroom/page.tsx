import Link from 'next/link';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Reveal } from '@/components/ux/reveal';
import { Button } from '@/components/ui/button';
import { ClosingCta, PageHero, Wrap } from '@/components/marketing/sections';
import { ArrowRight } from 'lucide-react';

const TRIAL_NOTE = '14-day free trial · Credit card required · Paid plans renew automatically.';

const featured = {
  title: 'The launch moved. Here’s what to check before you reschedule.',
  paragraphs: [
    'Start with the posts closest to going live. Take any outdated posts off the schedule while you edit. Search the caption, artwork and linked page for the old date. Don’t forget phrases like “tomorrow” or “this Friday.”',
    'Next, check each market’s offer and local time. Ask the reviewer to approve the revised version. Finally, scan the calendar for reminders that now fall after the launch.',
  ],
};

const guides = [
  {
    title: 'What to send a client when you need a decision',
    paragraphs: [
      '“Thoughts?” can mean anything from a quick proofread to a new concept. Try a narrower request.',
      '“Please confirm the launch date and price on slide three by Thursday at noon IST. Once you approve, we’ll schedule the post for Friday.”',
    ],
  },
  {
    title: 'A weekly report your client can read in a minute',
    paragraphs: [
      'Open with the campaign goal. Show one result tied to it, compare it with the previous week and explain what changed. Close with the decision you need from the client.',
      'If the goal was website visits, lead with clicks where available. A popular post and a post that sends people to your site may be two different posts.',
    ],
  },
  {
    title: 'One shoot, three stories',
    paragraphs: [
      'Film the finished product, one step in the process and the answer to a common customer question. Use the first clip to announce the launch, the second to show the craft and the third to help someone decide.',
    ],
  },
];

export default function NewsroomPage() {
  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content">
        <PageHero
          title="SocioVik Newsroom"
          lead="How do you get a clear yes from a client? What belongs in a one-minute report? Read short guides you can put to work on your next campaign, along with news from SocioVik."
          photo={{ id: '1499750310107-5fef28a66643', alt: 'A laptop, a coffee mug and a notebook on a wooden desk', position: 'object-[50%_65%]' }}
        >
          <Button size="lg" variant="secondary" className="mt-8" asChild>
            <a href="#guides">Browse Guides</a>
          </Button>
        </PageHero>

        <section id="guides" className="scroll-mt-16 py-16 sm:py-24">
          <Wrap className="grid gap-8 lg:grid-cols-12 lg:gap-16">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:col-span-4">Featured guide</h2>
            <Reveal className="lg:col-span-8">
              <h3 className="text-2xl font-bold leading-tight">{featured.title}</h3>
              <div className="mt-4 space-y-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
                {featured.paragraphs.map((p) => <p key={p}>{p}</p>)}
              </div>
            </Reveal>
          </Wrap>
        </section>

        <section className="bg-muted py-16 sm:py-24">
          <Wrap className="grid gap-8 lg:grid-cols-12 lg:gap-16">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:col-span-4">From the blog</h2>
            <div className="divide-y lg:col-span-8">
              {guides.map((g) => (
                <Reveal key={g.title} className="py-8 first:pt-0 last:pb-0">
                  <h3 className="text-xl font-bold">{g.title}</h3>
                  <div className="mt-3 max-w-2xl space-y-3 text-base leading-relaxed text-muted-foreground sm:text-lg">
                    {g.paragraphs.map((p) => <p key={p}>{p}</p>)}
                  </div>
                </Reveal>
              ))}
            </div>
          </Wrap>
        </section>

        <section className="py-16 sm:py-24">
          <Wrap className="grid gap-8 lg:grid-cols-12 lg:gap-16">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:col-span-4">Product updates and company news</h2>
            <p className="text-lg leading-relaxed text-muted-foreground lg:col-span-8">
              Find release notes, product announcements and official statements here.
            </p>
          </Wrap>
        </section>

        <section className="bg-muted py-16 sm:py-24">
          <Wrap className="grid gap-8 lg:grid-cols-12 lg:gap-16">
            <h2 className="text-3xl font-bold leading-tight sm:text-4xl lg:col-span-4">Media enquiries</h2>
            <p className="text-lg leading-relaxed lg:col-span-8">
              Writing about SocioVik? Send your publication, topic, questions and deadline to{' '}
              <a href="mailto:hello@sociovik.com?subject=Media%20enquiry" className="font-semibold text-primary underline underline-offset-4">hello@sociovik.com</a>{' '}
              with “Media enquiry” in the subject line.
            </p>
          </Wrap>
        </section>

        <div className="pt-16 sm:pt-24">
          <ClosingCta
            title="Try a guide with your own campaign"
            text="Choose a launch date and schedule the teaser, announcement and follow-up together."
            actions={
              <Button size="lg" asChild>
                <Link href="/signup">Start your free trial <ArrowRight className="ml-2 h-4 w-4" /></Link>
              </Button>
            }
            note={TRIAL_NOTE}
          />
        </div>
      </main>

      <Footer />
    </div>
  );
}
