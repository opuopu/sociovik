'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase';
import {
  Zap, BarChart3, Calendar, Globe, Shield, Clock,
  ArrowRight
} from 'lucide-react';

const features = [
  {
    icon: Zap,
    title: 'AI Content Generation',
    description: 'Generate engaging posts, captions, and hashtags with advanced AI — tailored to each platform.',
  },
  {
    icon: Calendar,
    title: 'Smart Scheduling',
    description: 'Schedule posts for a time you choose and publish them from one place.',
  },
  {
    icon: BarChart3,
    title: 'Deep Analytics',
    description: 'Review post performance in the analytics dashboard and reports.',
  },
  {
    icon: Globe,
    title: 'Multi-Platform',
    description: 'Connect and manage several social accounts from one dashboard.',
  },
  {
    icon: Shield,
    title: 'Team Roles',
    description: 'Invite teammates and clients with role-based access to each workspace.',
  },
  {
    icon: Clock,
    title: 'Scheduled Publishing',
    description: 'Posts you schedule are published automatically at the time you set.',
  },
];

const steps = [
  { step: '01', title: 'Connect your accounts', description: 'Link your social media accounts to a workspace.' },
  { step: '02', title: 'Create with AI', description: 'Generate post content from a prompt.' },
  { step: '03', title: 'Schedule & analyze', description: 'Schedule posts and review their performance.' },
];

function useCms(slug: string): Record<string, unknown> {
  const [content, setContent] = useState<Record<string, unknown>>({});
  useEffect(() => {
    let alive = true;
    supabase
      .from('cms_pages')
      .select('content')
      .eq('slug', slug)
      .eq('is_published', true)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive || error || !data) return;
        const c = data.content;
        if (c && typeof c === 'object' && !Array.isArray(c)) setContent(c as Record<string, unknown>);
      });
    return () => { alive = false; };
  }, [slug]);
  return content;
}

// Plain text only: non-strings are ignored and the value is rendered as a text node.
function cmsText(v: unknown, max = 300): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
}

export default function HomePage() {
  const cms = useCms('home');
  const heroTitle = cmsText(cms.hero_title, 120);
  const heroSubtitle = cmsText(cms.hero_subtitle, 300);
  const heroCta = cmsText(cms.hero_cta, 40);
  const featuresTitle = cmsText(cms.features_title, 120);
  const featuresSubtitle = cmsText(cms.features_subtitle, 300);
  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      {/* Hero Section */}
      <section className="pt-24 pb-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto text-center">
          <Badge variant="secondary" className="mb-6 bg-blue-50 text-blue-700 border-blue-100 hover:bg-blue-50">
            <Zap className="w-3 h-3 mr-1" />
            AI-Powered Social Media Management
          </Badge>
          <h1 className="text-5xl sm:text-6xl lg:text-7xl font-bold text-gray-900 tracking-tight mb-6 text-balance">
            {heroTitle ?? (
              <>
                Create. Schedule.<span className="text-blue-600"> Automate.</span>
                <br />All in one place.
              </>
            )}
          </h1>
          <p className="text-xl text-gray-500 max-w-2xl mx-auto mb-10 text-balance">
            {heroSubtitle ?? 'Create content with AI, schedule posts, and review performance from one workspace.'}
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Button size="lg" className="bg-blue-600 hover:bg-blue-700 text-white h-12 px-8 text-base font-medium" asChild>
              <Link href="/signup">
                {heroCta ?? 'Start for free'} <ArrowRight className="ml-2 w-4 h-4" />
              </Link>
            </Button>
            <Button size="lg" variant="outline" className="h-12 px-8 text-base" asChild>
              <Link href="/pricing">View pricing</Link>
            </Button>
          </div>
          <p className="mt-4 text-sm text-gray-400">Free plan: 150 tokens per day</p>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="py-24 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <Badge variant="secondary" className="mb-4 bg-blue-50 text-blue-700 border-blue-100">Features</Badge>
            <h2 className="text-4xl font-bold text-gray-900 mb-4">{featuresTitle ?? 'Everything you need to manage social media'}</h2>
            <p className="text-lg text-gray-500 max-w-2xl mx-auto">{featuresSubtitle ?? 'AI content creation, scheduling, publishing, analytics and team collaboration in one platform.'}</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {features.map((feature) => (
              <div key={feature.title} className="p-6 rounded-xl border border-gray-100 hover:border-blue-100 hover:shadow-sm transition-all group">
                <div className="w-10 h-10 bg-blue-50 rounded-lg flex items-center justify-center mb-4 group-hover:bg-blue-100 transition-colors">
                  <feature.icon className="w-5 h-5 text-blue-600" />
                </div>
                <h3 className="text-lg font-semibold text-gray-900 mb-2">{feature.title}</h3>
                <p className="text-gray-500 text-sm leading-relaxed">{feature.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="py-24 bg-gray-50 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <Badge variant="secondary" className="mb-4 bg-blue-50 text-blue-700 border-blue-100">How it works</Badge>
            <h2 className="text-4xl font-bold text-gray-900 mb-4">How SocioVik works</h2>
            <p className="text-lg text-gray-500 max-w-xl mx-auto">Three steps from setup to published posts.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {steps.map((step, i) => (
              <div key={step.step} className="relative">
                {i < steps.length - 1 && (
                  <div className="hidden md:block absolute top-8 left-full w-full h-0.5 bg-blue-100 -translate-x-8 z-0" />
                )}
                <div className="relative z-10 bg-white rounded-xl p-6 border border-gray-100 shadow-sm">
                  <div className="text-5xl font-bold text-blue-100 mb-4">{step.step}</div>
                  <h3 className="text-lg font-semibold text-gray-900 mb-2">{step.title}</h3>
                  <p className="text-gray-500 text-sm">{step.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-24 bg-blue-600 px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl mx-auto text-center">
          <h2 className="text-4xl font-bold text-white mb-4">Start with the free plan</h2>
          <p className="text-blue-100 text-lg mb-10">Create an account and try SocioVik at no cost.</p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Button size="lg" className="bg-white text-blue-600 hover:bg-blue-50 h-12 px-8 font-medium" asChild>
              <Link href="/signup">Get started for free <ArrowRight className="ml-2 w-4 h-4" /></Link>
            </Button>
            <Button size="lg" variant="ghost" className="text-white hover:bg-blue-500 h-12 px-8" asChild>
              <Link href="/pricing">See pricing</Link>
            </Button>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
