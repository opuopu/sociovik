'use client';

import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as NavigationMenu from '@radix-ui/react-navigation-menu';
import {
  ArrowRight, BarChart3, Briefcase, CalendarDays, CheckCheck, ChevronDown,
  CircleHelp, Info, Mail, PenLine, Route, Star, type LucideIcon,
} from 'lucide-react';
import { focusOnLight } from '@/components/shell/nav-link';
import { photoUrl } from '@/components/marketing/sections';
import { cn } from '@/lib/utils';

interface MenuLink {
  href: string;
  label: string;
  icon: LucideIcon;
}

// Each feature has its own colour, so the menu can be scanned by icon.
const FEATURES: (MenuLink & { text: string; color: string })[] = [
  { href: '/#create', label: 'Create', text: 'Posts, captions and images with AI', icon: PenLine, color: 'bg-orange-100 text-orange-700' },
  { href: '/#schedule', label: 'Schedule', text: 'Calendar and automatic publishing', icon: CalendarDays, color: 'bg-pink-100 text-pink-700' },
  { href: '/#approvals', label: 'Approve', text: 'One review queue for team and clients', icon: CheckCheck, color: 'bg-emerald-100 text-emerald-700' },
  { href: '/#analytics', label: 'Analyze', text: 'Post performance and reports', icon: BarChart3, color: 'bg-blue-100 text-blue-700' },
  { href: '/#reviews', label: 'Reviews', text: 'Review requests to your customers', icon: Star, color: 'bg-violet-100 text-violet-700' },
];

const RESOURCES: { title: string; links: MenuLink[] }[] = [
  {
    title: 'Get help',
    links: [
      { href: '/#how-it-works', label: 'How it works', icon: Route },
      { href: '/faq', label: 'FAQ', icon: CircleHelp },
      { href: '/contact', label: 'Contact us', icon: Mail },
    ],
  },
  {
    title: 'Company',
    links: [
      { href: '/about', label: 'About us', icon: Info },
      { href: '/careers', label: 'Careers', icon: Briefcase },
    ],
  },
];

const PLAIN_LINKS = [
  { href: '/integrations', label: 'Integrations' },
  { href: '/pricing', label: 'Pricing' },
];

function FeatureIcon({ icon: Icon, color }: { icon: LucideIcon; color: string }) {
  return (
    <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-full', color)}>
      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
    </span>
  );
}

// The line sits on the bottom edge of the bar.
const topItem = cn(
  'relative flex h-16 items-center gap-1 whitespace-nowrap px-3 text-sm font-semibold text-foreground transition-colors hover:text-brand',
  'after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-brand after:opacity-0 after:transition-opacity',
  focusOnLight
);
const topItemActive = 'text-brand after:opacity-100';

const panel =
  'absolute top-full rounded-b-xl border border-t-0 bg-card text-card-foreground shadow-float duration-200 ease-out-soft data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-1';

const menuLink = cn(
  'flex items-center gap-3 rounded-lg px-2 py-2.5 text-sm font-semibold transition-colors hover:bg-muted',
  focusOnLight
);

function MenuTrigger({ children, active, onOpen }: { children: React.ReactNode; active?: boolean; onOpen: () => void }) {
  return (
    <NavigationMenu.Trigger
      className={cn(topItem, 'group data-[state=open]:text-brand data-[state=open]:after:opacity-100', active && topItemActive)}
      // Hover opens the menu for a mouse, so a click keeps it open. Touch and keyboard still toggle it.
      onClick={(e) => {
        if ((e.nativeEvent as PointerEvent).pointerType !== 'mouse') return;
        e.preventDefault();
        onOpen();
      }}
    >
      {children}
      <ChevronDown className="h-4 w-4 transition-transform duration-200 group-data-[state=open]:rotate-180" aria-hidden="true" />
    </NavigationMenu.Trigger>
  );
}

/** The menu of the public site on large screens. */
export function SiteMenu({ className }: { className?: string }) {
  const pathname = usePathname();
  const [open, setOpen] = React.useState('');
  const inResources = RESOURCES.some((group) => group.links.some((link) => link.href === pathname));
  return (
    <NavigationMenu.Root aria-label="Main navigation" delayDuration={80} value={open} onValueChange={setOpen} className={className}>
      <NavigationMenu.List className="flex items-center">
        <NavigationMenu.Item value="features">
          <MenuTrigger onOpen={() => setOpen('features')}>Features</MenuTrigger>
          <NavigationMenu.Content className={cn(panel, '-left-36 w-[min(62rem,calc(100vw-4rem))] p-6')}>
            <p className="border-b pb-4 text-lg font-bold">Follow a post from the first idea to the customer review</p>
            <ul className="mt-6 grid grid-cols-5 gap-3">
              {FEATURES.map((feature) => (
                <li key={feature.href}>
                  <NavigationMenu.Link asChild>
                    <Link
                      href={feature.href}
                      className={cn('flex h-full flex-col rounded-lg border p-4 transition-colors hover:border-foreground', focusOnLight)}
                    >
                      <FeatureIcon icon={feature.icon} color={feature.color} />
                      <span className="mt-4 text-lg font-bold">{feature.label}</span>
                      <span className="mt-1 text-sm leading-snug">{feature.text}</span>
                    </Link>
                  </NavigationMenu.Link>
                </li>
              ))}
            </ul>
            <NavigationMenu.Link asChild>
              <Link href="/#features" className={cn('mt-5 inline-flex items-center gap-2 rounded text-sm font-bold hover:text-brand', focusOnLight)}>
                See all features <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </NavigationMenu.Link>
          </NavigationMenu.Content>
        </NavigationMenu.Item>

        {PLAIN_LINKS.map((link) => {
          const active = pathname === link.href;
          return (
            <NavigationMenu.Item key={link.href}>
              <NavigationMenu.Link asChild active={active}>
                <Link href={link.href} className={cn(topItem, active && topItemActive)}>{link.label}</Link>
              </NavigationMenu.Link>
            </NavigationMenu.Item>
          );
        })}

        <NavigationMenu.Item value="resources" className="relative">
          <MenuTrigger active={inResources} onOpen={() => setOpen('resources')}>Resources</MenuTrigger>
          <NavigationMenu.Content className={cn(panel, '-left-32 flex w-[42rem] overflow-hidden')}>
            <div className="grid flex-1 grid-cols-2 gap-8 p-6">
              {RESOURCES.map((group) => (
                <div key={group.title}>
                  <p className="border-b px-2 pb-3 text-sm text-muted-foreground">{group.title}</p>
                  <ul className="mt-3">
                    {group.links.map((link) => (
                      <li key={link.href}>
                        <NavigationMenu.Link asChild active={pathname === link.href}>
                          <Link href={link.href} className={cn(menuLink, pathname === link.href && 'text-brand')}>
                            <link.icon className="h-[18px] w-[18px] text-muted-foreground" aria-hidden="true" />
                            {link.label}
                          </Link>
                        </NavigationMenu.Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="w-56 shrink-0 bg-muted p-6">
              <div className="relative aspect-[3/2] overflow-hidden rounded-lg bg-border">
                <Image src={photoUrl('1515378791036-0648a3ef77b2', 480)} alt="" fill sizes="176px" className="object-cover" />
              </div>
              <p className="mt-4 text-sm font-semibold leading-snug">The free plan comes with 150 tokens every day</p>
              <NavigationMenu.Link asChild>
                <Link href="/pricing" className={cn('mt-3 inline-block rounded text-sm font-semibold underline underline-offset-4 hover:text-brand', focusOnLight)}>
                  Compare plans
                </Link>
              </NavigationMenu.Link>
            </div>
          </NavigationMenu.Content>
        </NavigationMenu.Item>
      </NavigationMenu.List>
    </NavigationMenu.Root>
  );
}

/** The same links as a list, for the menu on phones and tablets. */
export function SiteMenuList({ onNavigate }: { onNavigate: () => void }) {
  const pathname = usePathname();
  const heading = 'px-3 pb-1 pt-5 text-sm text-muted-foreground';
  const row = cn(
    'flex min-h-12 items-center gap-3 rounded-lg px-3 py-2 text-base font-semibold text-foreground transition-colors hover:bg-muted',
    focusOnLight
  );
  return (
    <>
      <p className={cn(heading, 'pt-3')}>Features</p>
      <ul className="sm:grid sm:grid-cols-2">
        {FEATURES.map((feature) => (
          <li key={feature.href}>
            <Link href={feature.href} onClick={onNavigate} className={row}>
              <FeatureIcon icon={feature.icon} color={feature.color} />
              {feature.label}
            </Link>
          </li>
        ))}
      </ul>
      <ul className="mt-3 border-t pt-3">
        {PLAIN_LINKS.map((link) => {
          const active = pathname === link.href;
          return (
            <li key={link.href}>
              <Link href={link.href} onClick={onNavigate} aria-current={active ? 'page' : undefined} className={cn(row, active && 'text-brand')}>
                {link.label}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="border-t sm:grid sm:grid-cols-2">
        {RESOURCES.map((group) => (
          <div key={group.title}>
            <p className={heading}>{group.title}</p>
            <ul>
              {group.links.map((link) => {
                const active = pathname === link.href;
                return (
                  <li key={link.href}>
                    <Link href={link.href} onClick={onNavigate} aria-current={active ? 'page' : undefined} className={cn(row, active && 'text-brand')}>
                      <link.icon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                      {link.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </>
  );
}
