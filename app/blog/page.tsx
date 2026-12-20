import { getCmsContent } from '@/lib/cms-server';
import { BlogView } from './blog-view';

export const revalidate = 60;

export default async function BlogPage() {
  return <BlogView cms={await getCmsContent('blog')} />;
}
