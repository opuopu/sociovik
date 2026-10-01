'use client';

import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { MapPin, Clock, ArrowRight, Heart, Zap, Users, TrendingUp } from 'lucide-react';

const openings = [
  {
    title: 'Senior Frontend Engineer',
    department: 'Engineering',
    location: 'Bengaluru / Remote',
    type: 'Full-time',
  },
  {
    title: 'AI/ML Engineer',
    department: 'AI Research',
    location: 'Bengaluru / Remote',
    type: 'Full-time',
  },
  {
    title: 'Product Designer',
    department: 'Design',
    location: 'Remote',
    type: 'Full-time',
  },
  {
    title: 'Growth Marketing Manager',
    department: 'Marketing',
    location: 'Bengaluru',
    type: 'Full-time',
  },
  {
    title: 'Customer Success Manager',
    department: 'Support',
    location: 'Remote',
    type: 'Full-time',
  },
];

const perks = [
  { icon: Zap, title: 'Competitive salary', desc: 'Market-leading compensation with equity options.' },
  { icon: Heart, title: 'Health coverage', desc: 'Comprehensive medical, dental, and vision for you and your family.' },
  { icon: TrendingUp, title: 'Growth budget', desc: '₹50,000 annual budget for courses, books, and conferences.' },
  { icon: Users, title: 'Remote-friendly', desc: 'Work from anywhere in India with flexible hours.' },
];

export default function CareersPage() {
  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      <section className="pt-28 pb-16 px-4 sm:px-6 lg:px-8 text-center">
        <div className="max-w-2xl mx-auto">
          <Badge variant="secondary" className="mb-6 bg-blue-50 text-blue-700 border-blue-100">Careers</Badge>
          <h1 className="text-5xl font-bold text-gray-900 mb-4">Build the future of social media</h1>
          <p className="text-xl text-gray-500">Join a passionate team on a mission to make AI-powered social media tools accessible to every creator and business.</p>
        </div>
      </section>

      <section className="py-16 bg-gray-50 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold text-gray-900">Why join SocioVik?</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {perks.map((perk) => (
              <div key={perk.title} className="bg-white p-5 rounded-xl border border-gray-100">
                <div className="w-10 h-10 bg-blue-50 rounded-lg flex items-center justify-center mb-3">
                  <perk.icon className="w-5 h-5 text-blue-600" />
                </div>
                <h3 className="font-semibold text-gray-900 mb-1">{perk.title}</h3>
                <p className="text-sm text-gray-500">{perk.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-24 px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl mx-auto">
          <div className="text-center mb-12">
            <Badge variant="secondary" className="mb-4 bg-blue-50 text-blue-700 border-blue-100">Open positions</Badge>
            <h2 className="text-3xl font-bold text-gray-900">Join our team</h2>
          </div>
          <div className="space-y-3">
            {openings.map((job) => (
              <div key={job.title} className="flex flex-col sm:flex-row sm:items-center justify-between p-5 border border-gray-100 rounded-xl hover:border-blue-100 hover:shadow-sm transition-all group">
                <div>
                  <h3 className="font-semibold text-gray-900 group-hover:text-blue-600 transition-colors">{job.title}</h3>
                  <div className="flex items-center gap-3 mt-1.5 flex-wrap">
                    <span className="text-sm text-gray-500">{job.department}</span>
                    <span className="flex items-center gap-1 text-xs text-gray-400">
                      <MapPin className="w-3 h-3" />{job.location}
                    </span>
                    <span className="flex items-center gap-1 text-xs text-gray-400">
                      <Clock className="w-3 h-3" />{job.type}
                    </span>
                  </div>
                </div>
                <Button variant="outline" size="sm" className="mt-3 sm:mt-0 gap-1.5" asChild>
                  <Link href="/contact">
                    Apply <ArrowRight className="w-3 h-3" />
                  </Link>
                </Button>
              </div>
            ))}
          </div>
          <p className="text-center text-sm text-gray-400 mt-8">
            Don't see a fit?{' '}
            <Link href="/contact" className="text-blue-600 hover:underline">Send us your resume</Link> — we'd love to hear from you.
          </p>
        </div>
      </section>

      <Footer />
    </div>
  );
}
