'use client';

import Link from 'next/link';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Zap, BarChart3, Calendar, Globe, Shield, Clock, Users, TrendingUp,
  CheckCircle, ArrowRight, Twitter, Instagram, Linkedin, Youtube, Star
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
    description: 'Schedule posts at optimal times to maximize reach and engagement across all platforms.',
  },
  {
    icon: BarChart3,
    title: 'Deep Analytics',
    description: 'Track performance with real-time metrics, audience insights, and competitive analysis.',
  },
  {
    icon: Globe,
    title: 'Multi-Platform',
    description: 'Manage Twitter, Instagram, LinkedIn, Facebook, YouTube, and TikTok from one dashboard.',
  },
  {
    icon: Shield,
    title: 'Enterprise Security',
    description: 'Bank-grade encryption, SSO support, and role-based access control for your team.',
  },
  {
    icon: Clock,
    title: 'Time-Saving Automation',
    description: 'Automate repetitive tasks and focus on strategy while SocioVik handles the execution.',
  },
];

const stats = [
  { value: '50K+', label: 'Active users' },
  { value: '2.4M+', label: 'Posts published' },
  { value: '99.9%', label: 'Uptime SLA' },
  { value: '4.9/5', label: 'Average rating' },
];

const testimonials = [
  {
    name: 'Priya Sharma',
    role: 'Marketing Director, TechCorp',
    avatar: 'PS',
    content: 'SocioVik transformed our social media strategy. We\'ve seen a 3x increase in engagement since switching.',
  },
  {
    name: 'Rahul Verma',
    role: 'Founder, GrowthLabs',
    avatar: 'RV',
    content: 'The AI content generation is incredibly accurate. It understands our brand voice perfectly.',
  },
  {
    name: 'Anita Patel',
    role: 'Social Media Manager',
    avatar: 'AP',
    content: 'Managing 15+ accounts is now effortless. The scheduling feature alone saves me 10+ hours weekly.',
  },
];

const steps = [
  { step: '01', title: 'Connect your accounts', description: 'Link all your social media profiles in under 2 minutes.' },
  { step: '02', title: 'Create with AI', description: 'Generate platform-optimized content with a single prompt.' },
  { step: '03', title: 'Schedule & analyze', description: 'Schedule posts at peak times and track performance in real-time.' },
];

export default function HomePage() {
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
            Create. Schedule.<span className="text-blue-600"> Automate.</span>
            <br />All in one place.
          </h1>
          <p className="text-xl text-gray-500 max-w-2xl mx-auto mb-10 text-balance">
            Create compelling content, schedule posts, and analyze performance — all powered by AI. Join 50,000+ creators and marketers growing with SocioVik.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Button size="lg" className="bg-blue-600 hover:bg-blue-700 text-white h-12 px-8 text-base font-medium" asChild>
              <Link href="/signup">
                Start for free <ArrowRight className="ml-2 w-4 h-4" />
              </Link>
            </Button>
            <Button size="lg" variant="outline" className="h-12 px-8 text-base" asChild>
              <Link href="/pricing">View pricing</Link>
            </Button>
          </div>
          <p className="mt-4 text-sm text-gray-400">No credit card required · 150 free tokens daily</p>

          {/* Platform icons */}
          <div className="mt-16 flex items-center justify-center gap-8 opacity-50">
            <Twitter className="w-7 h-7 text-gray-600" />
            <Instagram className="w-7 h-7 text-gray-600" />
            <Linkedin className="w-7 h-7 text-gray-600" />
            <Youtube className="w-7 h-7 text-gray-600" />
            <Globe className="w-7 h-7 text-gray-600" />
          </div>
          <p className="mt-3 text-xs text-gray-400 uppercase tracking-wide font-medium">Works with all major platforms</p>
        </div>
      </section>

      {/* Stats */}
      <section className="py-12 bg-gray-50 border-y border-gray-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
            {stats.map((stat) => (
              <div key={stat.label} className="text-center">
                <p className="text-3xl font-bold text-gray-900">{stat.value}</p>
                <p className="text-sm text-gray-500 mt-1">{stat.label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="py-24 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <Badge variant="secondary" className="mb-4 bg-blue-50 text-blue-700 border-blue-100">Features</Badge>
            <h2 className="text-4xl font-bold text-gray-900 mb-4">Everything you need to dominate social media</h2>
            <p className="text-lg text-gray-500 max-w-2xl mx-auto">A complete platform built for creators, marketers, and businesses of all sizes.</p>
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
            <h2 className="text-4xl font-bold text-gray-900 mb-4">Up and running in minutes</h2>
            <p className="text-lg text-gray-500 max-w-xl mx-auto">Three simple steps to start growing your social presence.</p>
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

      {/* Testimonials */}
      <section className="py-24 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <Badge variant="secondary" className="mb-4 bg-blue-50 text-blue-700 border-blue-100">Testimonials</Badge>
            <h2 className="text-4xl font-bold text-gray-900 mb-4">Loved by thousands of teams</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {testimonials.map((t) => (
              <div key={t.name} className="bg-white rounded-xl border border-gray-100 p-6 shadow-sm">
                <div className="flex items-center gap-1 mb-4">
                  {[...Array(5)].map((_, i) => (
                    <Star key={i} className="w-4 h-4 fill-yellow-400 text-yellow-400" />
                  ))}
                </div>
                <p className="text-gray-600 text-sm leading-relaxed mb-6">"{t.content}"</p>
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-blue-100 flex items-center justify-center text-xs font-semibold text-blue-700">
                    {t.avatar}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-gray-900">{t.name}</p>
                    <p className="text-xs text-gray-500">{t.role}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-24 bg-blue-600 px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl mx-auto text-center">
          <h2 className="text-4xl font-bold text-white mb-4">Start growing today — it's free</h2>
          <p className="text-blue-100 text-lg mb-10">Join 50,000+ creators who trust SocioVik to grow their social presence.</p>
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
