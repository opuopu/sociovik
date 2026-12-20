import { getCmsContent } from '@/lib/cms-server';
import { HomeView } from './home-view';

export const revalidate = 60;

export default async function HomePage() {
  return <HomeView cms={await getCmsContent('home')} />;
}
