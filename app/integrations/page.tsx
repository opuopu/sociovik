'use client';

import Link from 'next/link';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Reveal } from '@/components/ux/reveal';
import { ClosingCta, HERO_OVERLAP, PageHero, Wrap } from '@/components/marketing/sections';
import { PlatformMark, type PlatformKey } from '@/components/marketing/platforms';
import { cn } from '@/lib/utils';
import { ArrowRight, Check, ImageIcon, PenLine } from 'lucide-react';

const aiFeatures = [
  {
    name: 'AI text generation',
    icon: PenLine,
    description: 'Generate captions, post copy and ideas with AI, adapted to your tone and platform.',
    features: ['Captions and post copy', 'Multiple tones', 'Platform optimization'],
  },
  {
    name: 'AI image and media generation',
    icon: ImageIcon,
    description: 'Create visuals for your posts with AI image and media generation.',
    features: ['Image generation', 'Uses your token balance'],
  },
];

const socialPlatforms: { name: string; key: PlatformKey; description: string; live: boolean }[] = [
  { name: 'Facebook', key: 'facebook', description: 'Connect pages and publish posts to your Facebook audience.', live: true },
  { name: 'Instagram', key: 'instagram', description: 'Connect your account and publish posts to Instagram.', live: true },
  { name: 'YouTube', key: 'youtube', description: 'Connect your channel and publish to YouTube.', live: true },
  { name: 'Telegram', key: 'telegram', description: 'Post to Telegram channels and groups via bot token integration.', live: true },
  { name: 'LinkedIn', key: 'linkedin', description: 'Share professional content with your network.', live: false },
  { name: 'Twitter / X', key: 'x', description: 'Schedule and publish posts to X.', live: false },
  { name: 'Threads', key: 'threads', description: 'Publish to Meta\'s text-based conversation platform.', live: false },
  { name: 'Pinterest', key: 'pinterest', description: 'Publish pins to your Pinterest boards.', live: false },
  { name: 'TikTok', key: 'tiktok', description: 'Publish to TikTok\'s short-video audience.', live: false },
];

const livePlatforms = socialPlatforms.filter((p) => p.live);
const comingPlatforms = socialPlatforms.filter((p) => !p.live);

export default function IntegrationsPage() {
  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content">
        <PageHero
          title="Connect everything you need"
          lead="The AI tools and social platforms SocioVik works with."
          photo={{ id: '1519389950473-47ba0277781c', alt: 'Laptops, phones and notebooks on a shared table, seen from above', desktopOnly: true }}
          overlap
        >
          <h2 className="mt-14 text-2xl font-bold sm:mt-20 sm:text-3xl">Social platforms</h2>
        </PageHero>

        {/* The available platforms sit half on the teal. */}
        <section className="pb-20 sm:pb-24">
          <Wrap className={cn(HERO_OVERLAP, '!-mt-32 sm:!-mt-40')}>
            <ul className="stagger grid gap-5 [--stagger-step:90ms] sm:grid-cols-2 lg:grid-cols-4">
              {livePlatforms.map((platform) => (
                <li key={platform.key} className="rounded-xl bg-card p-6 shadow-float">
                  <div className="flex items-start justify-between gap-3">
                    <PlatformMark platform={platform.key} size="lg" />
                    <Badge variant="success">Available</Badge>
                  </div>
                  <h3 className="mt-6 text-lg font-semibold">{platform.name}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{platform.description}</p>
                </li>
              ))}
            </ul>

            <Reveal className="mt-16 grid gap-6 lg:grid-cols-12 lg:gap-16">
              <h3 className="text-2xl font-bold lg:col-span-4">Coming soon</h3>
              <ul className="divide-y lg:col-span-8">
                {comingPlatforms.map((platform) => (
                  <li key={platform.key} className="flex items-center gap-4 py-4 first:pt-0 last:pb-0">
                    <PlatformMark platform={platform.key} muted />
                    <div className="sm:flex sm:flex-1 sm:items-baseline sm:gap-6">
                      <h4 className="font-semibold sm:w-32 sm:shrink-0">{platform.name}</h4>
                      <p className="text-sm leading-relaxed text-muted-foreground">{platform.description}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </Reveal>
          </Wrap>
        </section>

        {/* AI */}
        <section className="bg-muted py-20 sm:py-24">
          <Wrap>
            <Reveal>
              <h2 className="text-3xl font-bold sm:text-4xl">AI</h2>
            </Reveal>
            <Reveal stagger className="mt-10 grid gap-6 [--stagger-step:100ms] lg:grid-cols-2">
                {aiFeatures.map((provider) => (
                  <div key={provider.name} className="rounded-xl bg-card p-6 shadow-card sm:p-10">
                    <div className="flex items-start justify-between gap-3">
                      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                        <provider.icon className="h-6 w-6" aria-hidden="true" />
                      </span>
                      <Badge variant="success">Available</Badge>
                    </div>
                    <h3 className="mt-6 text-xl font-bold">{provider.name}</h3>
                    <p className="mt-2 leading-relaxed text-muted-foreground">{provider.description}</p>
                    <ul className="mt-6 space-y-2.5 text-sm font-medium">
                      {provider.features.map((f) => (
                        <li key={f} className="flex items-center gap-2.5">
                          <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                          {f}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
            </Reveal>
          </Wrap>
        </section>

        <div className="pt-20 sm:pt-28">
          <ClosingCta
            title="Ready to connect your accounts?"
            text="Sign up for free and connect your first social account in minutes."
            actions={
              <Button size="lg" asChild>
                <Link href="/signup">Get started free <ArrowRight className="ml-2 h-4 w-4" /></Link>
              </Button>
            }
          />
        </div>
      </main>

      <Footer />
    </div>
  );
}
