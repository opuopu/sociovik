'use client';

import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as NavigationMenu from '@radix-ui/react-navigation-menu';
import {
  ArrowRight, Briefcase, CalendarCheck, ChevronDown, CircleHelp, Info, Mail, Newspaper, Route, type LucideIcon,
} from 'lucide-react';
import { focusOnLight } from '@/components/shell/nav-link';
import { photoUrl } from '@/components/marketing/sections';
import { featureHref, industryHref, INDUSTRIES, PRODUCTS, SOLUTION_GROUPS, SOLUTIONS } from '@/lib/marketing-pages';
import { GST_NOTE } from '@/lib/gst';
import { DEFAULT_PLAN_LIMITS, formatRupees, PLAN_NAMES, type PaidPlan } from '@/lib/pricing';
import { cn } from '@/lib/utils';

interface MenuLink {
  href: string;
  label: string;
  icon: LucideIcon;
}

const RESOURCES: { title: string; links: MenuLink[] }[] = [
  {
    title: 'Get help',
    links: [
      { href: '/help', label: 'Help Center', icon: CircleHelp },
      { href: '/contact', label: 'Contact us', icon: Mail },
      { href: '/#how-it-works', label: 'How it works', icon: Route },
      { href: '/request-demo', label: 'Request a demo', icon: CalendarCheck },
    ],
  },
  {
    title: 'Company',
    links: [
      { href: '/about', label: 'About us', icon: Info },
      { href: '/careers', label: 'Careers', icon: Briefcase },
      { href: '/newsroom', label: 'Newsroom', icon: Newspaper },
    ],
  },
];

const PLAN_LINES: Record<PaidPlan, string> = {
  essential: 'For creators and small businesses.',
  premium: 'For growing teams that publish daily.',
  ultimate: 'For agencies with many clients.',
};

const PRICING = [
  ...DEFAULT_PLAN_LIMITS.map((plan) => ({
    href: `/pricing#${PLAN_NAMES[plan.plan_key].toLowerCase()}`,
    label: PLAN_NAMES[plan.plan_key],
    price: `${formatRupees(plan.monthly_price_paise)}/month`,
    text: PLAN_LINES[plan.plan_key],
  })),
  { href: '/request-demo', label: 'Enterprise', price: 'Custom price', text: 'For large teams with their own needs.' },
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
  'relative flex h-[99px] items-center gap-0.5 whitespace-nowrap px-1.5 text-[13px] font-semibold xl:text-sm text-foreground transition-colors hover:text-brand',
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
      <ChevronDown className="hidden h-3.5 w-3.5 transition-transform xl:block duration-200 group-data-[state=open]:rotate-180" aria-hidden="true" />
    </NavigationMenu.Trigger>
  );
}

function PlainLink({ href, label }: { href: string; label: string }) {
  const active = usePathname() === href;
  return (
    <NavigationMenu.Item>
      <NavigationMenu.Link asChild active={active}>
        <Link href={href} className={cn(topItem, active && topItemActive)}>{label}</Link>
      </NavigationMenu.Link>
    </NavigationMenu.Item>
  );
}

function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  const active = usePathname() === href;
  return (
    <NavigationMenu.Link asChild active={active}>
      <Link href={href} className={cn(menuLink, active && 'text-brand')}>{children}</Link>
    </NavigationMenu.Link>
  );
}

/** The menu of the public site on large screens. */
export function SiteMenu({ className }: { className?: string }) {
  const pathname = usePathname();
  const [open, setOpen] = React.useState('');
  const inProducts = pathname === '/features' || PRODUCTS.some((page) => featureHref(page) === pathname);
  const inSolutions = SOLUTIONS.some((page) => featureHref(page) === pathname);
  const inIndustries = INDUSTRIES.some((page) => industryHref(page) === pathname);
  const inResources = RESOURCES.some((group) => group.links.some((link) => link.href === pathname));
  return (
    <NavigationMenu.Root aria-label="Main navigation" delayDuration={80} value={open} onValueChange={setOpen} className={className}>
      <NavigationMenu.List className="flex items-center">
        <NavigationMenu.Item value="products">
          <MenuTrigger active={inProducts} onOpen={() => setOpen('products')}>Products</MenuTrigger>
          <NavigationMenu.Content className={cn(panel, '-left-36 w-[min(56rem,calc(100vw-4rem))] p-6')}>
            <p className="border-b pb-4 text-lg font-bold">Follow a post from the first idea to the customer review</p>
            <ul className="mt-6 grid grid-cols-3 gap-3">
              {PRODUCTS.map((page) => (
                <li key={page.slug}>
                  <NavigationMenu.Link asChild active={pathname === featureHref(page)}>
                    <Link
                      href={featureHref(page)}
                      className={cn('flex h-full flex-col rounded-lg border p-4 transition-colors hover:border-foreground', focusOnLight)}
                    >
                      <FeatureIcon icon={page.icon} color={page.color} />
                      <span className="mt-4 text-lg font-bold">{page.label}</span>
                      <span className="mt-1 text-sm leading-snug">{page.text}</span>
                    </Link>
                  </NavigationMenu.Link>
                </li>
              ))}
            </ul>
            <NavigationMenu.Link asChild>
              <Link href="/features" className={cn('mt-5 inline-flex items-center gap-2 rounded text-sm font-bold hover:text-brand', focusOnLight)}>
                See all features <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </NavigationMenu.Link>
          </NavigationMenu.Content>
        </NavigationMenu.Item>

        <NavigationMenu.Item value="solutions">
          <MenuTrigger active={inSolutions} onOpen={() => setOpen('solutions')}>Solutions</MenuTrigger>
          <NavigationMenu.Content className={cn(panel, '-left-36 grid w-[min(52rem,calc(100vw-4rem))] grid-cols-3 gap-6 p-6')}>
            {SOLUTION_GROUPS.map((group) => (
              <div key={group.title}>
                <p className="border-b px-2 pb-3 text-sm text-muted-foreground">{group.title}</p>
                <ul className="mt-3">
                  {group.pages.map((page) => (
                    <li key={page.slug}>
                      <TextLink href={featureHref(page)}>
                        <page.icon className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />
                        {page.label}
                      </TextLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </NavigationMenu.Content>
        </NavigationMenu.Item>

        <PlainLink href="/integrations" label="Integrations" />

        <NavigationMenu.Item value="industries" className="relative">
          <MenuTrigger active={inIndustries} onOpen={() => setOpen('industries')}>Industries</MenuTrigger>
          <NavigationMenu.Content className={cn(panel, '-left-32 w-[30rem] p-4')}>
            <ul className="grid grid-cols-2 gap-x-4">
              {INDUSTRIES.map((page) => (
                <li key={page.slug}>
                  <TextLink href={industryHref(page)}>
                    <page.icon className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />
                    {page.label}
                  </TextLink>
                </li>
              ))}
            </ul>
          </NavigationMenu.Content>
        </NavigationMenu.Item>

        <NavigationMenu.Item value="resources" className="relative">
          <MenuTrigger active={inResources} onOpen={() => setOpen('resources')}>Resources</MenuTrigger>
          <NavigationMenu.Content className={cn(panel, '-left-80 flex w-[42rem] overflow-hidden')}>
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
              <p className="mt-4 text-sm font-semibold leading-snug">Every plan starts with a 14-day free trial</p>
            </div>
          </NavigationMenu.Content>
        </NavigationMenu.Item>

        <NavigationMenu.Item value="pricing" className="relative">
          <MenuTrigger active={pathname === '/pricing'} onOpen={() => setOpen('pricing')}>Pricing</MenuTrigger>
          <NavigationMenu.Content className={cn(panel, '-left-48 w-[24rem] p-4')}>
            <ul>
              {PRICING.map((plan) => (
                <li key={plan.label}>
                  <NavigationMenu.Link asChild>
                    <Link href={plan.href} className={cn('block rounded-lg px-2 py-2.5 transition-colors hover:bg-muted', focusOnLight)}>
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="text-sm font-bold">{plan.label}</span>
                        <span className="text-xs font-semibold tabular-nums">{plan.price}</span>
                      </span>
                      <span className="mt-0.5 block text-sm leading-snug text-muted-foreground">{plan.text}</span>
                    </Link>
                  </NavigationMenu.Link>
                </li>
              ))}
            </ul>
            <p className="mt-1 px-2 text-xs text-muted-foreground">Monthly prices, {GST_NOTE}.</p>
            <NavigationMenu.Link asChild>
              <Link href="/pricing#compare" className={cn('mt-2 flex items-center gap-2 rounded border-t px-2 pt-3 text-sm font-bold hover:text-brand', focusOnLight)}>
                Compare all plans <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </NavigationMenu.Link>
          </NavigationMenu.Content>
        </NavigationMenu.Item>
        <PlainLink href="/request-demo" label="Enterprise" />
      </NavigationMenu.List>
    </NavigationMenu.Root>
  );
}

/** The same links as a list, for the menu on phones and tablets. */
export function SiteMenuList({ onNavigate }: { onNavigate: () => void }) {
  const pathname = usePathname();
  const row = cn(
    'flex min-h-12 items-center gap-3 rounded-lg px-3 py-2 text-base font-semibold text-foreground transition-colors hover:bg-muted',
    focusOnLight
  );

  const item = (href: string, label: string, Icon?: LucideIcon) => {
    const active = pathname === href;
    return (
      <li key={label}>
        <Link href={href} onClick={onNavigate} aria-current={active ? 'page' : undefined} className={cn(row, active && 'text-brand')}>
          {Icon && <Icon className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
          {label}
        </Link>
      </li>
    );
  };

  const section = (title: string, children: React.ReactNode) => (
    <details className="group border-b">
      <summary className={cn(row, 'cursor-pointer list-none justify-between [&::-webkit-details-marker]:hidden')}>
        {title}
        <ChevronDown className="h-5 w-5 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <ul className="pb-2 sm:grid sm:grid-cols-2">{children}</ul>
    </details>
  );

  return (
    <>
      {section('Products', (
        <>
          {PRODUCTS.map((page) => item(featureHref(page), page.label, page.icon))}
          {item('/features', 'See all features', ArrowRight)}
        </>
      ))}
      {section('Solutions', SOLUTIONS.map((page) => item(featureHref(page), page.label, page.icon)))}
      <ul className="border-b">{item('/integrations', 'Integrations')}</ul>
      {section('Industries', INDUSTRIES.map((page) => item(industryHref(page), page.label, page.icon)))}
      {section('Resources', RESOURCES.flatMap((group) => group.links).map((link) => item(link.href, link.label, link.icon)))}
      {section('Pricing', (
        <>
          {PRICING.map((plan) => item(plan.href, `${plan.label} · ${plan.price}`))}
          {item('/pricing#compare', 'Compare all plans', ArrowRight)}
        </>
      ))}
      <ul>
        {item('/request-demo', 'Enterprise')}
      </ul>
    </>
  );
}
