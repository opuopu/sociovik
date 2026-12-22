import type { Metadata } from 'next';

export const SITE_URL = 'https://www.sociovik.com';

interface PageSeo {
  /** Full title as published; the site title template is not applied. */
  title: string;
  description: string;
  /** Path starting with a slash; '/' for the home page. */
  path: string;
  keywords: string[];
}

export function pageMetadata({ title, description, path, keywords }: PageSeo): Metadata {
  const url = path === '/' ? SITE_URL : `${SITE_URL}${path}`;
  return {
    title: { absolute: title },
    description,
    keywords,
    alternates: { canonical: url },
    openGraph: { type: 'website', siteName: 'SocioVik', title, description, url },
    twitter: { card: 'summary_large_image', title, description },
  };
}
