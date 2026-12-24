'use client';

import Link from 'next/link';
import { Instagram, Facebook } from 'lucide-react';
import { Logo } from '@/components/ux/logo';
import { CONSENT_OPEN_EVENT } from '@/lib/consent';
import { featureHref, industryHref, INDUSTRIES, PRODUCTS } from '@/lib/marketing-pages';
import { cn } from '@/lib/utils';
import { focusOnDark } from './shell/nav-link';

const columns = [
  {
    title: 'About',
    links: [
      { label: 'About us', href: '/about' },
      { label: 'Careers', href: '/careers' },
      { label: 'Newsroom', href: '/newsroom' },
      { label: 'Contact', href: '/contact' },
    ],
  },
  {
    title: 'Plans',
    links: [
      { label: 'Pricing', href: '/pricing' },
      { label: 'Start free trial', href: '/signup' },
      { label: 'Enterprise', href: '/request-demo' },
      { label: 'All features', href: '/features' },
    ],
  },
  { title: 'Products', links: PRODUCTS.map((page) => ({ label: page.label, href: featureHref(page) })) },
  { title: 'Industries', links: INDUSTRIES.map((page) => ({ label: page.label, href: industryHref(page) })) },
  {
    title: 'Resources',
    links: [
      { label: 'Help Center', href: '/help' },
      { label: 'Integrations', href: '/integrations' },
      { label: 'How it works', href: '/#how-it-works' },
      { label: 'Request a demo', href: '/request-demo' },
    ],
  },
  {
    title: 'Support',
    links: [
      { label: 'Help Center', href: '/help' },
      { label: 'Contact us', href: '/contact' },
      { label: 'Refund policy', href: '/refund' },
      { label: 'Shipping', href: '/shipping' },
    ],
  },
];

const legalLinks = [
  { label: 'Privacy Policy', href: '/privacy' },
  { label: 'Terms of Use', href: '/terms' },
  { label: 'Refund Policy', href: '/refund' },
];

const socialLinks = [
  { icon: Instagram, href: 'https://www.instagram.com/sociovike', label: 'Instagram' },
  { icon: Facebook, href: 'https://www.facebook.com/profile.php?id=61592067834136', label: 'Facebook' },
];

const footerLink = cn(
  'rounded text-sm text-sidebar-muted underline-offset-4 transition-colors hover:text-sidebar-foreground hover:underline',
  focusOnDark
);

export function Footer() {
  return (
    <footer className="bg-sidebar text-sidebar-foreground">
      <div className="mx-auto max-w-7xl px-4 pb-8 pt-14 sm:px-6 lg:px-8">
        <Logo href="/" tone="light" />
        <p className="mt-3 max-w-md text-sm text-sidebar-muted">Create, schedule and publish your social media content from one dashboard.</p>

        <nav aria-label="Footer" className="mt-10 grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-3 lg:grid-cols-6">
          {columns.map((column) => (
            <div key={column.title}>
              <h2 className="text-sm font-bold">{column.title}</h2>
              <ul className="mt-4 space-y-3">
                {column.links.map((link) => (
                  <li key={link.label}>
                    <Link href={link.href} className={footerLink}>{link.label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="mt-12 flex flex-col gap-6 border-t border-sidebar-border pt-8 text-sm text-sidebar-muted lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <p>&copy; 2026 SocioVik. All rights reserved.</p>
            <p>SocioVik is owned and operated by Edworld Advertising Private Limited.</p>
          </div>
          <ul className="flex flex-wrap gap-x-6 gap-y-3">
            {legalLinks.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className={footerLink}>{link.label}</Link>
              </li>
            ))}
            <li>
              <button type="button" className={footerLink} onClick={() => window.dispatchEvent(new Event(CONSENT_OPEN_EVENT))}>
                Cookie settings
              </button>
            </li>
          </ul>
          <div className="flex items-center gap-3">
            {socialLinks.map((s) => (
              <a
                key={s.label}
                href={s.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={s.label}
                className={cn(
                  'flex h-11 w-11 items-center justify-center rounded-full bg-sidebar-accent text-sidebar-foreground transition-colors hover:bg-sidebar-foreground hover:text-sidebar',
                  focusOnDark
                )}
              >
                <s.icon className="h-5 w-5" aria-hidden="true" />
              </a>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
