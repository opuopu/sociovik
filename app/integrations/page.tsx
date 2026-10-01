'use client';

import Link from 'next/link';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CheckCircle, ArrowRight, Zap } from 'lucide-react';

const aiProviders = [
  {
    name: 'OpenAI (GPT-4)',
    slug: 'openai',
    icon: '🤖',
    description: 'Industry-leading large language model for text generation, captions, and copywriting.',
    features: ['Text generation', 'Multiple tones', 'Platform optimization'],
    status: 'Available',
  },
  {
    name: 'Google Gemini',
    slug: 'gemini',
    icon: '✨',
    description: 'Google\'s multimodal AI model with exceptional reasoning and creative capabilities.',
    features: ['Text generation', 'Multilingual', 'Fast responses'],
    status: 'Available',
  },
  {
    name: 'OpenRouter',
    slug: 'openrouter',
    icon: '🔀',
    description: 'Access to 50+ AI models through a single API — maximize variety and minimize cost.',
    features: ['50+ AI models', 'Cost optimization', 'Fallback routing'],
    status: 'Available',
  },
  {
    name: 'Flux',
    slug: 'flux',
    icon: '🖼️',
    description: 'State-of-the-art AI image generation for creating stunning visuals for your posts.',
    features: ['Image generation', 'Image variations', 'Style control'],
    status: 'Available',
  },
  {
    name: 'SageMind',
    slug: 'sagemind',
    icon: '🧠',
    description: 'Specialized AI provider optimized for marketing content and brand voice consistency.',
    features: ['Marketing copy', 'Brand voice', 'Ad creative'],
    status: 'Available',
  },
  {
    name: 'NanoBanana',
    slug: 'nanobanana',
    icon: '🍌',
    description: 'Lightweight, fast AI provider for quick content generation at scale.',
    features: ['Fast generation', 'High volume', 'Cost effective'],
    status: 'Available',
  },
];

const socialPlatforms = [
  { name: 'Twitter / X', icon: '𝕏', description: 'Schedule and publish tweets, threads, and engage with your audience.' },
  { name: 'Instagram', icon: '📷', description: 'Publish posts, reels, and stories with AI-generated captions and hashtags.' },
  { name: 'LinkedIn', icon: '💼', description: 'Share professional content, articles, and grow your business network.' },
  { name: 'Facebook', icon: '📘', description: 'Manage pages, publish posts, and reach your Facebook audience.' },
  { name: 'YouTube', icon: '▶', description: 'Generate video descriptions, tags, and optimize your YouTube presence.' },
  { name: 'Threads', icon: '🧵', description: 'Publish to Meta\'s text-based conversation platform.' },
  { name: 'TikTok', icon: '🎵', description: 'Create captions and content for TikTok\'s short-video audience.' },
  { name: 'Pinterest', icon: '📌', description: 'Publish pins with AI-optimized descriptions for maximum discovery.' },
  { name: 'WhatsApp', icon: '💬', description: 'Broadcast messages and updates through WhatsApp Business.' },
  { name: 'Telegram', icon: '✈️', description: 'Post to Telegram channels and groups via bot token integration.' },
  { name: 'ShareChat', icon: '🇮🇳', description: 'Reach India\'s regional-language social media audience on ShareChat.' },
  { name: 'Moj, Josh & Chingari', icon: '🎬', description: 'Publish to India\'s leading short-video platforms.' },
];

export default function IntegrationsPage() {
  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      <section className="pt-28 pb-16 px-4 sm:px-6 lg:px-8 text-center">
        <div className="max-w-2xl mx-auto">
          <Badge variant="secondary" className="mb-6 bg-blue-50 text-blue-700 border-blue-100">Integrations</Badge>
          <h1 className="text-5xl font-bold text-gray-900 mb-4">Connect everything you need</h1>
          <p className="text-xl text-gray-500">SocioVik integrates with leading AI providers and all major social media platforms.</p>
        </div>
      </section>

      {/* AI Providers */}
      <section className="pb-24 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-8 h-8 bg-blue-50 rounded-lg flex items-center justify-center">
              <Zap className="w-4 h-4 text-blue-600" />
            </div>
            <h2 className="text-2xl font-bold text-gray-900">AI Providers</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-20">
            {aiProviders.map((provider) => (
              <div key={provider.slug} className="p-5 border border-gray-100 rounded-xl hover:border-blue-100 hover:shadow-sm transition-all">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <span className="text-2xl">{provider.icon}</span>
                    <h3 className="font-semibold text-gray-900">{provider.name}</h3>
                  </div>
                  <span className="text-xs font-medium text-green-600 bg-green-50 px-2 py-0.5 rounded-full border border-green-100">
                    {provider.status}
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
                <h3 className="font-semibold text-gray-900 text-sm mb-1">{platform.name}</h3>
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
