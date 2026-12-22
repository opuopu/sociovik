import './globals.css';
import type { Metadata } from 'next';
import { Montserrat } from 'next/font/google';
import { AuthProvider } from '@/lib/auth-context';
import { Toaster } from '@/components/ui/toaster';

// Variable font, so every weight comes from one file.
const montserrat = Montserrat({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });

const BASE_URL = 'https://www.sociovik.com';

export const metadata: Metadata = {
  metadataBase: new URL(BASE_URL),
  title: {
    default: 'SocioVik — AI-Powered Social Media Management',
    template: '%s — SocioVik',
  },
  description:
    'Create, schedule, and publish social media content with AI. Manage all your platforms from one dashboard.',
  keywords: [
    'social media management',
    'AI content generation',
    'social media scheduling',
    'content automation',
    'social media analytics',
    'multi-platform publishing',
    'AI social media',
    'social media dashboard',
  ],
  authors: [{ name: 'SocioVik' }],
  creator: 'SocioVik',
  publisher: 'SocioVik',
  applicationName: 'SocioVik',
  category: 'Social Media Management',
  alternates: {
    canonical: BASE_URL,
  },
  viewport: {
    width: 'device-width',
    initialScale: 1,
    maximumScale: 5,
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: BASE_URL,
    siteName: 'SocioVik',
    title: 'SocioVik — AI-Powered Social Media Management',
    description:
      'Create, schedule, and publish social media content with AI. Manage all your platforms from one dashboard.',
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'SocioVik — AI-Powered Social Media Management',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'SocioVik — AI-Powered Social Media Management',
    description:
      'Create, schedule, and publish social media content with AI. Manage all your platforms from one dashboard.',
    images: ['/og-image.png'],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large',
      'max-snippet': -1,
      'max-video-preview': -1,
    },
  },
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '16x16 32x32 48x48 64x64' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-touch-icon.png',
  },
};

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'SocioVik',
  applicationCategory: 'BusinessApplication',
  operatingSystem: 'Web',
  description:
    'AI-powered social media management platform for creators, marketers, and businesses. Generate, schedule, publish, and analyze social media content.',
  url: BASE_URL,
  offers: {
    '@type': 'Offer',
    price: '0',
    priceCurrency: 'INR',
    description: '14-day free trial, no credit card required. Paid plans from ₹1,599/month + 18% GST.',
  },
  publisher: {
    '@type': 'Organization',
    name: 'SocioVik',
    url: BASE_URL,
    logo: `${BASE_URL}/logo.png`,
    sameAs: ['https://www.instagram.com/sociovike', 'https://www.facebook.com/profile.php?id=61592067834136'],
  },
};

const orgJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'SocioVik',
  url: BASE_URL,
  logo: `${BASE_URL}/logo.png`,
  contactPoint: {
    '@type': 'ContactPoint',
    contactType: 'customer support',
    url: `${BASE_URL}/contact`,
    availableLanguage: 'English',
  },
    sameAs: ['https://www.instagram.com/sociovike', 'https://www.facebook.com/profile.php?id=61592067834136'],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={montserrat.variable}>
      <body className="font-sans">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:z-[100] focus:top-4 focus:left-4 focus:px-4 focus:py-2 focus:bg-primary focus:text-primary-foreground focus:rounded-lg focus:text-sm focus:font-medium"
        >
          Skip to main content
        </a>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
        />
        <AuthProvider>
          {children}
          <Toaster />
        </AuthProvider>
      </body>
    </html>
  );
}
