'use client';

import Link from 'next/link';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Zap, Target, Heart, Globe, ArrowRight } from 'lucide-react';

const values = [
  {
    icon: Zap,
    title: 'Innovation First',
    description: 'We push the boundaries of AI to deliver tools that give creators and marketers a real competitive edge.',
  },
  {
    icon: Heart,
    title: 'Creator-Centric',
    description: 'Everything we build starts with one question: does this genuinely help our users grow their audience?',
  },
  {
    icon: Target,
    title: 'Results-Driven',
    description: 'We measure success by the results our users achieve — engagement, reach, and real business growth.',
  },
  {
    icon: Globe,
    title: 'Built for India & Beyond',
    description: 'Designed for the world but rooted in India, supporting every major platform including Indian social networks.',
  },
];

const team = [
  { name: 'Arjun Mehta', role: 'CEO & Co-founder', initials: 'AM', bg: 'bg-blue-100 text-blue-700' },
  { name: 'Sneha Rajan', role: 'CTO & Co-founder', initials: 'SR', bg: 'bg-teal-100 text-teal-700' },
  { name: 'Vikram Nair', role: 'Head of AI', initials: 'VN', bg: 'bg-orange-100 text-orange-700' },
  { name: 'Priya Desai', role: 'Head of Product', initials: 'PD', bg: 'bg-green-100 text-green-700' },
];

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      <section className="pt-28 pb-16 px-4 sm:px-6 lg:px-8 text-center">
        <div className="max-w-3xl mx-auto">
          <Badge variant="secondary" className="mb-6 bg-blue-50 text-blue-700 border-blue-100">
            About SocioVik
          </Badge>
          <h1 className="text-5xl font-bold text-gray-900 mb-6">
            Empowering creators with the power of AI
          </h1>
          <p className="text-xl text-gray-500 leading-relaxed">
            SocioVik was founded with a simple belief: every creator and business, regardless of size, deserves access to enterprise-grade social media tools. We combine cutting-edge AI with an intuitive platform to make that possible.
          </p>
        </div>
      </section>

      <section className="py-16 bg-gray-50 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8 text-center">
            {[
              { value: '50K+', label: 'Active users' },
              { value: '2.4M+', label: 'Posts published' },
              { value: '6', label: 'AI providers' },
              { value: '15+', label: 'Platforms supported' },
            ].map((stat) => (
              <div key={stat.label}>
                <p className="text-4xl font-bold text-blue-600">{stat.value}</p>
                <p className="text-sm text-gray-500 mt-1">{stat.label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-24 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <Badge variant="secondary" className="mb-4 bg-blue-50 text-blue-700 border-blue-100">Our Values</Badge>
            <h2 className="text-4xl font-bold text-gray-900">What drives us</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {values.map((v) => (
              <div key={v.title} className="p-6 rounded-xl border border-gray-100 hover:border-blue-100 hover:shadow-sm transition-all">
                <div className="w-10 h-10 bg-blue-50 rounded-lg flex items-center justify-center mb-4">
                  <v.icon className="w-5 h-5 text-blue-600" />
                </div>
                <h3 className="text-lg font-semibold text-gray-900 mb-2">{v.title}</h3>
                <p className="text-gray-500 text-sm leading-relaxed">{v.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-24 bg-gray-50 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <Badge variant="secondary" className="mb-4 bg-blue-50 text-blue-700 border-blue-100">The Team</Badge>
            <h2 className="text-4xl font-bold text-gray-900">Meet the people behind SocioVik</h2>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
            {team.map((member) => (
              <div key={member.name} className="text-center">
                <div className={`w-20 h-20 rounded-2xl ${member.bg} flex items-center justify-center text-2xl font-bold mx-auto mb-4`}>
                  {member.initials}
                </div>
                <p className="font-semibold text-gray-900">{member.name}</p>
                <p className="text-sm text-gray-500">{member.role}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-24 bg-blue-600 px-4 sm:px-6 lg:px-8 text-center">
        <div className="max-w-2xl mx-auto">
          <h2 className="text-4xl font-bold text-white mb-4">Ready to grow your social presence?</h2>
          <p className="text-blue-100 mb-8">Join 50,000+ creators who trust SocioVik every day.</p>
          <Button size="lg" className="bg-white text-blue-600 hover:bg-blue-50" asChild>
            <Link href="/signup">Get started for free <ArrowRight className="ml-2 w-4 h-4" /></Link>
          </Button>
        </div>
      </section>

      <Footer />
    </div>
  );
}
