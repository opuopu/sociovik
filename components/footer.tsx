'use client';

import Link from 'next/link';
import { Instagram, Facebook } from 'lucide-react';
import { Logo } from '@/components/ux/logo';
import { cn } from '@/lib/utils';
import { focusOnDark } from './shell/nav-link';

const footerLinks = {
  company: [
    { label: 'About Us', href: '/about' },
    { label: 'FAQ', href: '/faq' },
    { label: 'Careers', href: '/careers' },
    { label: 'Contact Us', href: '/contact' },
    { label: 'Request a Demo', href: '/request-demo' },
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
  { icon: Instagram, href: 'https://www.instagram.com/sociovike', label: 'Instagram' },
  { icon: Facebook, href: 'https://www.facebook.com/profile.php?id=61592067834136', label: 'Facebook' },
];

const footerLink = cn(
  'rounded text-sm text-sidebar-muted underline-offset-4 transition-colors hover:text-sidebar-foreground hover:underline',
  focusOnDark
);

interface FooterColumnProps {
  title: string;
  links: { label: string; href: string }[];
}

function FooterColumn({ title, links }: FooterColumnProps) {
  return (
    <div>
      <h2 className="mb-5 text-base font-semibold text-sidebar-foreground">{title}</h2>
      <ul className="space-y-3">
        {links.map((link) => (
          <li key={link.label}>
            <Link href={link.href} className={footerLink}>{link.label}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Footer() {
  return (
    <footer className="bg-sidebar text-sidebar-foreground">
      <div className="mx-auto max-w-7xl px-4 pb-8 pt-16 sm:px-6 lg:px-8 lg:pt-20">
        <div className="mb-14 grid grid-cols-2 gap-x-8 gap-y-12 md:grid-cols-3 lg:grid-cols-[2fr_1fr_1fr_1fr]">
          {/* Brand */}
          <div className="col-span-2 md:col-span-3 lg:col-span-1 lg:pr-12">
            <Logo href="/" tone="light" />
            <p className="mb-6 mt-5 max-w-sm text-sm leading-relaxed text-sidebar-muted">
              Social media management for creators, marketers and businesses. Create, schedule, publish and analyze in one place.
            </p>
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

          <FooterColumn title="Company" links={footerLinks.company} />
          <FooterColumn title="Features" links={footerLinks.features} />
          <FooterColumn title="Resources" links={footerLinks.resources} />
        </div>

        {/* Bottom bar */}
        <div className="flex flex-col items-start justify-between gap-4 border-t border-sidebar-border pt-8 sm:flex-row sm:items-center">
          <p className="text-sm text-sidebar-muted">
            &copy; {new Date().getFullYear()} SocioVik. All rights reserved.
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <Link href="/terms" className={footerLink}>Terms</Link>
            <Link href="/privacy" className={footerLink}>Privacy</Link>
            <Link href="/refund" className={footerLink}>Refunds</Link>
            <Link href="/contact" className={footerLink}>Contact</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
