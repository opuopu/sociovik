import { getCmsContent } from '@/lib/cms-server';
import { PricingView } from './pricing-view';

// Rendered per request: the cached page could be served as an empty 304 to every visitor.
// The CMS text itself is still cached for a minute in getCmsContent.
export const dynamic = 'force-dynamic';

export default async function PricingPage() {
  return <PricingView cms={await getCmsContent('pricing')} />;
}
