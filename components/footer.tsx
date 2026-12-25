'use client';

import Link from 'next/link';
import { PlatformIcon } from '@/components/marketing/platforms';
import { Logo } from '@/components/ux/logo';
import { useSeasonalTheme } from '@/components/ux/use-seasonal-theme';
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
  { platform: 'facebook', href: 'https://www.facebook.com/profile.php?id=61592067834136', label: 'Facebook' },
  { platform: 'instagram', href: 'https://www.instagram.com/sociovik', label: 'Instagram' },
  { platform: 'x', href: 'https://x.com/sociovik', label: 'X' },
  { platform: 'linkedin', href: 'https://www.linkedin.com/in/sociovik', label: 'LinkedIn' },
  { platform: 'youtube', href: 'https://www.youtube.com/@SocioVik', label: 'YouTube' },
  { platform: 'pinterest', href: 'https://in.pinterest.com/sociovik', label: 'Pinterest' },
  { platform: 'threads', href: 'https://www.threads.com/@sociovik', label: 'Threads' },
  { platform: 'bluesky', href: 'https://bsky.app/profile/sociovik.bsky.social', label: 'Bluesky' },
  { platform: 'tumblr', href: 'https://www.tumblr.com/blog/sociovik', label: 'Tumblr' },
];

const footerLink = cn(
  'rounded text-sm text-sidebar-muted underline-offset-4 transition-colors hover:text-sidebar-foreground hover:underline',
  focusOnDark
);

export function Footer() {
  const winter = useSeasonalTheme() === 'winter';

  return (
    <footer className={cn(
      'text-sidebar-foreground',
      winter
        ? "bg-[#022B3D] bg-[url('/seasonal/winter-footer.webp')] bg-cover max-lg:bg-[length:auto_600px] bg-bottom bg-no-repeat motion-reduce:bg-[url('/seasonal/winter-footer-still.webp')]"
        : 'bg-sidebar'
    )}>
      {/* In winter the extra bottom space leaves the snow scene clear of the text. */}
      <div className={cn('mx-auto max-w-7xl px-4 pt-14 sm:px-6 lg:px-8', winter ? 'pb-[120px]' : 'pb-8')}>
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
          <div className="flex flex-wrap items-center gap-2.5">
            {socialLinks.map((s) => (
              <a
                key={s.label}
                href={s.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`SocioVik on ${s.label}`}
                className={cn(
                  'flex h-11 w-11 items-center justify-center rounded-full bg-sidebar-accent text-sidebar-foreground transition-colors hover:bg-sidebar-foreground hover:text-sidebar',
                  focusOnDark
                )}
              >
                <PlatformIcon platform={s.platform} className="h-5 w-5" />
              </a>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
