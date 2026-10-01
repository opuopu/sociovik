'use client';

import Link from 'next/link';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Badge } from '@/components/ui/badge';
import { ArrowRight, Clock } from 'lucide-react';

const posts = [
  {
    slug: '#',
    category: 'AI & Content',
    title: '10 Ways AI is Transforming Social Media Marketing in 2026',
    excerpt: 'Discover how artificial intelligence is reshaping the way brands create, schedule, and analyze social media content.',
    date: 'May 28, 2026',
    readTime: '5 min read',
    author: 'Sneha Rajan',
    authorInitials: 'SR',
    authorBg: 'bg-teal-100 text-teal-700',
  },
  {
    slug: '#',
    category: 'Growth',
    title: 'How to Build a Viral Instagram Strategy Using AI-Generated Content',
    excerpt: 'A step-by-step playbook for using SocioVik to create high-engagement Instagram content consistently.',
    date: 'May 20, 2026',
    readTime: '7 min read',
    author: 'Priya Desai',
    authorInitials: 'PD',
    authorBg: 'bg-green-100 text-green-700',
  },
  {
    slug: '#',
    category: 'Product Updates',
    title: 'Introducing Multi-Provider AI: Choose Your Preferred AI Engine',
    excerpt: 'SocioVik now supports OpenAI, Gemini, OpenRouter, and more — giving you full control over your content generation.',
    date: 'May 12, 2026',
    readTime: '3 min read',
    author: 'Arjun Mehta',
    authorInitials: 'AM',
    authorBg: 'bg-blue-100 text-blue-700',
  },
  {
    slug: '#',
    category: 'Tips & Tricks',
    title: 'The Complete Guide to LinkedIn Content That Gets Noticed',
    excerpt: 'LinkedIn rewards consistency and quality. Learn how to use AI to build authority and generate leads.',
    date: 'May 5, 2026',
    readTime: '6 min read',
    author: 'Vikram Nair',
    authorInitials: 'VN',
    authorBg: 'bg-orange-100 text-orange-700',
  },
  {
    slug: '#',
    category: 'Industry Insights',
    title: 'India\'s Social Media Boom: Platforms You Can\'t Ignore in 2026',
    excerpt: 'ShareChat, Moj, Josh, and Chingari are growing fast. Here\'s why your brand should be on Indian social platforms.',
    date: 'Apr 28, 2026',
    readTime: '4 min read',
    author: 'Sneha Rajan',
    authorInitials: 'SR',
    authorBg: 'bg-teal-100 text-teal-700',
  },
  {
    slug: '#',
    category: 'Tutorials',
    title: 'Scheduling Social Media Posts for Maximum Reach: A Data-Backed Guide',
    excerpt: 'Timing matters. Learn the optimal posting times for each platform and how to automate your schedule with SocioVik.',
    date: 'Apr 20, 2026',
    readTime: '8 min read',
    author: 'Priya Desai',
    authorInitials: 'PD',
    authorBg: 'bg-green-100 text-green-700',
  },
];

const categories = ['All', 'AI & Content', 'Growth', 'Product Updates', 'Tips & Tricks', 'Industry Insights', 'Tutorials'];

export default function BlogPage() {
  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      <section className="pt-28 pb-16 px-4 sm:px-6 lg:px-8 text-center">
        <div className="max-w-2xl mx-auto">
          <Badge variant="secondary" className="mb-6 bg-blue-50 text-blue-700 border-blue-100">SocioVik Blog</Badge>
          <h1 className="text-5xl font-bold text-gray-900 mb-4">Insights, tips & updates</h1>
          <p className="text-xl text-gray-500">Strategy, tutorials, and product news to help you grow on social media.</p>
        </div>
      </section>

      <section className="pb-8 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-wrap gap-2 justify-center">
            {categories.map((cat) => (
              <button
                key={cat}
                className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors border ${
                  cat === 'All'
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'border-gray-200 text-gray-600 hover:border-blue-200 hover:text-blue-600'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="pb-24 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {posts.map((post) => (
            <Link
              key={post.title}
              href={post.slug}
              className="group block border border-gray-100 rounded-2xl overflow-hidden hover:border-blue-100 hover:shadow-md transition-all"
            >
              <div className="bg-gradient-to-br from-blue-50 to-blue-100 h-40 flex items-center justify-center">
                <span className="text-blue-200 text-6xl font-black select-none">S</span>
              </div>
              <div className="p-5">
                <Badge variant="secondary" className="mb-3 bg-blue-50 text-blue-700 border-blue-100 text-xs">
                  {post.category}
                </Badge>
                <h3 className="text-base font-semibold text-gray-900 mb-2 group-hover:text-blue-600 transition-colors leading-snug">
                  {post.title}
                </h3>
                <p className="text-sm text-gray-500 mb-4 line-clamp-2">{post.excerpt}</p>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className={`w-6 h-6 rounded-full ${post.authorBg} flex items-center justify-center text-xs font-semibold`}>
                      {post.authorInitials}
                    </div>
                    <div>
                      <p className="text-xs font-medium text-gray-700">{post.author}</p>
                      <div className="flex items-center gap-1 text-xs text-gray-400">
                        <Clock className="w-3 h-3" />
                        {post.readTime}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-gray-300 group-hover:text-blue-500 transition-colors" />
                </div>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <Footer />
    </div>
  );
}
