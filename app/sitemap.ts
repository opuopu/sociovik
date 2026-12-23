import type { MetadataRoute } from 'next';
import { FEATURE_PAGES, featureHref, industryHref, INDUSTRIES } from '@/lib/marketing-pages';

const BASE_URL = 'https://www.sociovik.com';

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const lastMonth = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const marketing = ['/features', ...FEATURE_PAGES.map(featureHref), ...INDUSTRIES.map(industryHref)];

  return [
    ...marketing.map((path) => ({ url: `${BASE_URL}${path}`, lastModified: lastMonth, changeFrequency: 'monthly' as const, priority: 0.7 })),
    { url: BASE_URL, lastModified: now, changeFrequency: 'weekly', priority: 1.0 },
    { url: `${BASE_URL}/pricing`, lastModified: lastMonth, changeFrequency: 'monthly', priority: 0.9 },
    { url: `${BASE_URL}/about`, lastModified: lastMonth, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${BASE_URL}/help`, lastModified: lastMonth, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${BASE_URL}/newsroom`, lastModified: now, changeFrequency: 'weekly', priority: 0.5 },
    { url: `${BASE_URL}/contact`, lastModified: lastMonth, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${BASE_URL}/request-demo`, lastModified: now, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${BASE_URL}/integrations`, lastModified: lastMonth, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${BASE_URL}/careers`, lastModified: now, changeFrequency: 'weekly', priority: 0.5 },
    { url: `${BASE_URL}/login`, lastModified: lastMonth, changeFrequency: 'yearly', priority: 0.3 },
    { url: `${BASE_URL}/signup`, lastModified: lastMonth, changeFrequency: 'yearly', priority: 0.4 },
    { url: `${BASE_URL}/terms`, lastModified: lastMonth, changeFrequency: 'yearly', priority: 0.3 },
    { url: `${BASE_URL}/privacy`, lastModified: lastMonth, changeFrequency: 'yearly', priority: 0.3 },
    { url: `${BASE_URL}/refund`, lastModified: lastMonth, changeFrequency: 'yearly', priority: 0.3 },
    { url: `${BASE_URL}/shipping`, lastModified: lastMonth, changeFrequency: 'yearly', priority: 0.3 },
  ];
}
