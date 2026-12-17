'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { FileText } from 'lucide-react';

function useCms(slug: string): Record<string, unknown> {
  const [content, setContent] = useState<Record<string, unknown>>({});
  useEffect(() => {
    let alive = true;
    supabase
      .from('cms_pages')
      .select('content')
      .eq('slug', slug)
      .eq('is_published', true)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive || error || !data) return;
        const c = data.content;
        if (c && typeof c === 'object' && !Array.isArray(c)) setContent(c as Record<string, unknown>);
      });
    return () => { alive = false; };
  }, [slug]);
  return content;
}

// Plain text only: non-strings are ignored and the value is rendered as a text node.
function cmsText(v: unknown, max = 300): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
}

export default function BlogPage() {
  const cms = useCms('blog');
  const heading = cmsText(cms.heading, 120);
  const subheading = cmsText(cms.subheading, 300);

  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      <section className="pt-28 pb-16 px-4 sm:px-6 lg:px-8 text-center">
        <div className="max-w-2xl mx-auto">
          <Badge variant="secondary" className="mb-6 bg-blue-50 text-blue-700 border-blue-100">SocioVik Blog</Badge>
          <h1 className="text-5xl font-bold text-gray-900 mb-4">{heading ?? 'Blog'}</h1>
          {subheading && <p className="text-xl text-gray-500">{subheading}</p>}
        </div>
      </section>

      <section className="pb-24 px-4 sm:px-6 lg:px-8">
        <div className="max-w-xl mx-auto text-center border border-gray-100 rounded-2xl py-16 px-6">
          <FileText className="w-10 h-10 text-gray-300 mx-auto mb-4" />
          <h2 className="text-lg font-semibold text-gray-900 mb-2">No articles yet</h2>
          <p className="text-sm text-gray-500 mb-6">There are no published articles at the moment.</p>
          <Button variant="outline" asChild>
            <Link href="/">Back to home</Link>
          </Button>
        </div>
      </section>

      <Footer />
    </div>
  );
}
