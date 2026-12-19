import { getCmsContent } from '@/lib/cms-server';
import { PricingView } from './pricing-view';

export const revalidate = 60;

export default async function PricingPage() {
  return <PricingView cms={await getCmsContent('pricing')} />;
}
