import { getCmsContent } from '@/lib/cms-server';
import { HomeView } from './home-view';

// Rendered per request: the cached page could be served as an empty 304 to every visitor.
// The CMS text itself is still cached for a minute in getCmsContent.
export const dynamic = 'force-dynamic';

export default async function HomePage() {
  return <HomeView cms={await getCmsContent('home')} />;
}
