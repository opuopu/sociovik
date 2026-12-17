'use client';

import Link from 'next/link';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CheckCircle, ArrowRight, Zap } from 'lucide-react';

const aiFeatures = [
  {
    name: 'AI text generation',
    icon: '✍️',
    description: 'Generate captions, post copy and ideas with AI, adapted to your tone and platform.',
    features: ['Captions and post copy', 'Multiple tones', 'Platform optimization'],
  },
  {
    name: 'AI image and media generation',
    icon: '🖼️',
    description: 'Create visuals for your posts with AI image and media generation.',
    features: ['Image generation', 'Uses your token balance'],
  },
];

const socialPlatforms = [
  { name: 'Facebook', icon: '📘', description: 'Connect pages and publish posts to your Facebook audience.', live: true },
  { name: 'Instagram', icon: '📷', description: 'Connect your account and publish posts to Instagram.', live: true },
  { name: 'YouTube', icon: '▶', description: 'Connect your channel and publish to YouTube.', live: true },
  { name: 'Telegram', icon: '✈️', description: 'Post to Telegram channels and groups via bot token integration.', live: true },
  { name: 'LinkedIn', icon: '💼', description: 'Share professional content with your network.', live: false },
  { name: 'Twitter / X', icon: '𝕏', description: 'Schedule and publish posts to X.', live: false },
  { name: 'Threads', icon: '🧵', description: 'Publish to Meta\'s text-based conversation platform.', live: false },
  { name: 'Pinterest', icon: '📌', description: 'Publish pins to your Pinterest boards.', live: false },
  { name: 'TikTok', icon: '🎵', description: 'Publish to TikTok\'s short-video audience.', live: false },
];

export default function IntegrationsPage() {
  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      <section className="pt-28 pb-16 px-4 sm:px-6 lg:px-8 text-center">
        <div className="max-w-2xl mx-auto">
          <Badge variant="secondary" className="mb-6 bg-blue-50 text-blue-700 border-blue-100">Integrations</Badge>
          <h1 className="text-5xl font-bold text-gray-900 mb-4">Connect everything you need</h1>
          <p className="text-xl text-gray-500">The AI tools and social platforms SocioVik works with.</p>
        </div>
      </section>

      {/* AI Providers */}
      <section className="pb-24 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-8 h-8 bg-blue-50 rounded-lg flex items-center justify-center">
              <Zap className="w-4 h-4 text-blue-600" />
            </div>
            <h2 className="text-2xl font-bold text-gray-900">AI</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-20">
            {aiFeatures.map((provider) => (
              <div key={provider.name} className="p-5 border border-gray-100 rounded-xl hover:border-blue-100 hover:shadow-sm transition-all">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <span className="text-2xl">{provider.icon}</span>
                    <h3 className="font-semibold text-gray-900">{provider.name}</h3>
                  </div>
                  <span className="text-xs font-medium text-green-600 bg-green-50 px-2 py-0.5 rounded-full border border-green-100">
                    Available
                  </span>
                </div>
                <p className="text-sm text-gray-500 mb-4">{provider.description}</p>
                <div className="space-y-1">
                  {provider.features.map((f) => (
                    <div key={f} className="flex items-center gap-2 text-xs text-gray-600">
                      <CheckCircle className="w-3 h-3 text-blue-500 flex-shrink-0" />
                      {f}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Social Platforms */}
          <div className="flex items-center gap-3 mb-8">
            <h2 className="text-2xl font-bold text-gray-900">Social Platforms</h2>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {socialPlatforms.map((platform) => (
              <div key={platform.name} className="p-4 border border-gray-100 rounded-xl hover:border-blue-100 hover:shadow-sm transition-all">
                <div className="text-2xl mb-2">{platform.icon}</div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <h3 className="font-semibold text-gray-900 text-sm">{platform.name}</h3>
                  {!platform.live && (
                    <span className="text-[10px] font-medium text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded-full">Coming soon</span>
                  )}
                </div>
                <p className="text-xs text-gray-500 leading-relaxed">{platform.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-16 bg-blue-600 px-4 sm:px-6 lg:px-8 text-center">
        <div className="max-w-2xl mx-auto">
          <h2 className="text-3xl font-bold text-white mb-4">Ready to connect your accounts?</h2>
          <p className="text-blue-100 mb-8">Sign up for free and connect your first social account in minutes.</p>
          <Button size="lg" className="bg-white text-blue-600 hover:bg-blue-50" asChild>
            <Link href="/signup">Get started free <ArrowRight className="ml-2 w-4 h-4" /></Link>
          </Button>
        </div>
      </section>

      <Footer />
    </div>
  );
}
