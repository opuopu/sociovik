'use client';

import Link from 'next/link';
import { Instagram, Facebook } from 'lucide-react';
import { Logo } from '@/components/ux/logo';
import { cn } from '@/lib/utils';
import { focusOnDark } from './shell/nav-link';

const footerLinks = [
  { label: 'Home', href: '/' },
  { label: 'About', href: '/about' },
  { label: 'Careers', href: '/careers' },
  { label: 'Newsroom', href: '/newsroom' },
  { label: 'Contact', href: '/contact' },
  { label: 'Help Center', href: '/help' },
  { label: 'Privacy Policy', href: '/privacy' },
  { label: 'Terms of Use', href: '/terms' },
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
        <div className="flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
          <Logo href="/" tone="light" />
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

        <nav aria-label="Footer" className="mt-10">
          <ul className="flex flex-wrap gap-x-6 gap-y-3">
            {footerLinks.map((link) => (
              <li key={link.label}>
                <Link href={link.href} className={footerLink}>{link.label}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="mt-10 flex flex-col gap-2 border-t border-sidebar-border pt-8 text-sm text-sidebar-muted">
          <p>SocioVik is owned and operated by Edworld Advertising Private Limited.</p>
          <p>&copy; 2026 SocioVik. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}
