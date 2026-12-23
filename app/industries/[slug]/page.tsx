import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { MarketingDetail } from '@/components/marketing/marketing-page';
import { INDUSTRIES } from '@/lib/marketing-pages';

interface Props {
  params: { slug: string };
}

const findPage = (slug: string) => INDUSTRIES.find((page) => page.slug === slug);

export function generateStaticParams() {
  return INDUSTRIES.map((page) => ({ slug: page.slug }));
}

export function generateMetadata({ params }: Props): Metadata {
  const page = findPage(params.slug);
  return page ? { title: page.title, description: page.intro } : {};
}

export default function IndustryPage({ params }: Props) {
  const page = findPage(params.slug);
  if (!page) notFound();
  return <MarketingDetail page={page} />;
}
