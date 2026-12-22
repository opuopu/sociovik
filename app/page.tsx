import { HomeView } from './home-view';
import { pageMetadata } from '@/lib/page-seo';

export const metadata = pageMetadata({
  title: 'Social Media Management Tool for Creators & Agencies | SocioVik',
  description:
    'Social media management tool for creators and agencies. Plan posts, collect client approvals and track results in one calendar. Start your 14-day free trial.',
  path: '/',
  keywords: [
    'Social media management tool',
    'Social media scheduler',
    'Social media calendar',
    'Social media analytics',
    'AI caption generator',
    'Social media management for agencies',
    'Social media scheduling for small businesses',
    'Social media tools for creators',
    'Manage multiple social media accounts',
    'Social media approval workflow',
    'Social media reporting for clients',
    'How do I schedule social media posts in advance?',
    'Can clients approve social media posts before publishing?',
    'Which social networks does SocioVik support?',
    'How do I track social media performance?',
  ],
});

// Rendered per request, as before: a cached copy of this page was once served as an empty 304.
export const dynamic = 'force-dynamic';

export default function HomePage() {
  return <HomeView />;
}
