import { getCmsContent } from '@/lib/cms-server';
import { CareersView } from './careers-view';

export const revalidate = 60;

export default async function CareersPage() {
  return <CareersView cms={await getCmsContent('careers')} />;
}
