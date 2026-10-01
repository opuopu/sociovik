'use client';

import Link from 'next/link';
import { Zap, Twitter, Instagram, Linkedin, Youtube, Facebook } from 'lucide-react';

const footerLinks = {
  company: [
    { label: 'About Us', href: '/about' },
    { label: 'Blog', href: '/blog' },
    { label: 'FAQ', href: '/faq' },
    { label: 'Careers', href: '/careers' },
    { label: 'Contact Us', href: '/contact' },
  ],
  features: [
    { label: 'AI Generation', href: '/integrations' },
    { label: 'Scheduling', href: '/pricing' },
    { label: 'Publishing', href: '/integrations' },
    { label: 'Analytics', href: '/pricing' },
    { label: 'Automation', href: '/pricing' },
  ],
  resources: [
    { label: 'Pricing', href: '/pricing' },
    { label: 'Terms & Conditions', href: '/terms' },
    { label: 'Privacy Policy', href: '/privacy' },
    { label: 'Refund Policy', href: '/refund' },
    { label: 'Shipping Policy', href: '/shipping' },
  ],
};

const socialLinks = [
  { icon: Twitter, href: 'https://twitter.com/sociovik', label: 'Twitter' },
  { icon: Instagram, href: 'https://instagram.com/sociovik', label: 'Instagram' },
  { icon: Linkedin, href: 'https://linkedin.com/company/sociovik', label: 'LinkedIn' },
  { icon: Youtube, href: 'https://youtube.com/@sociovik', label: 'YouTube' },
  { icon: Facebook, href: 'https://facebook.com/sociovik', label: 'Facebook' },
];

export function Footer() {
  return (
    <footer className="bg-gray-900 text-gray-400">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 pb-8">
        {/* 4-column grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10 mb-14">
          {/* Column 1: Brand */}
          <div>
            <Link href="/" className="inline-flex items-center gap-2.5 font-bold text-xl text-white mb-4">
              <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center flex-shrink-0">
                <Zap className="w-4 h-4 text-white" />
              </div>
              SocioVik
            </Link>
            <p className="text-sm text-gray-500 leading-relaxed mb-6">
              AI-powered social media management for creators, marketers, and businesses. Generate, schedule, publish, and analyze — all in one place.
            </p>
            <div className="flex items-center gap-3">
              {socialLinks.map((s) => (
                <a
                  key={s.label}
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={s.label}
                  className="w-8 h-8 rounded-lg bg-gray-800 flex items-center justify-center hover:bg-blue-600 hover:text-white transition-colors text-gray-400"
                >
                  <s.icon className="w-3.5 h-3.5" />
                </a>
              ))}
            </div>
          </div>

          {/* Column 2: Company */}
          <div>
            <h4 className="text-sm font-semibold text-white mb-5 uppercase tracking-wider">Company</h4>
            <ul className="space-y-3">
              {footerLinks.company.map((link) => (
                <li key={link.label}>
                  <Link href={link.href} className="text-sm text-gray-400 hover:text-white transition-colors">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 3: Features */}
          <div>
            <h4 className="text-sm font-semibold text-white mb-5 uppercase tracking-wider">Features</h4>
            <ul className="space-y-3">
              {footerLinks.features.map((link) => (
                <li key={link.label}>
                  <Link href={link.href} className="text-sm text-gray-400 hover:text-white transition-colors">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 4: Resources */}
          <div>
            <h4 className="text-sm font-semibold text-white mb-5 uppercase tracking-wider">Resources</h4>
            <ul className="space-y-3">
              {footerLinks.resources.map((link) => (
                <li key={link.label}>
                  <Link href={link.href} className="text-sm text-gray-400 hover:text-white transition-colors">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Bottom bar */}
        <div className="pt-8 border-t border-gray-800 flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-xs text-gray-600">
            &copy; {new Date().getFullYear()} SocioVik. All rights reserved.
          </p>
          <div className="flex items-center gap-5 text-xs text-gray-600">
            <Link href="/terms" className="hover:text-gray-400 transition-colors">Terms</Link>
            <Link href="/privacy" className="hover:text-gray-400 transition-colors">Privacy</Link>
            <Link href="/refund" className="hover:text-gray-400 transition-colors">Refunds</Link>
            <Link href="/contact" className="hover:text-gray-400 transition-colors">Contact</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
