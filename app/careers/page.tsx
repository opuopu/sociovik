'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { MapPin, Clock } from 'lucide-react';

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

interface Position { title: string; department: string | null; location: string | null; type: string | null }

function cmsPositions(v: unknown): Position[] {
  if (!Array.isArray(v)) return [];
  const out: Position[] = [];
  for (const item of v.slice(0, 50)) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const title = cmsText(o.title, 120);
    if (!title) continue;
    out.push({ title, department: cmsText(o.department, 80), location: cmsText(o.location, 80), type: cmsText(o.type, 40) });
  }
  return out;
}

export default function CareersPage() {
  const cms = useCms('careers');
  const heading = cmsText(cms.heading, 120);
  const subheading = cmsText(cms.subheading, 300);
  const openings = cmsPositions(cms.positions);
  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      <section className="pt-28 pb-16 px-4 sm:px-6 lg:px-8 text-center">
        <div className="max-w-2xl mx-auto">
          <Badge variant="secondary" className="mb-6 bg-blue-50 text-blue-700 border-blue-100">Careers</Badge>
          <h1 className="text-5xl font-bold text-gray-900 mb-4">{heading ?? 'Careers'}</h1>
          {subheading && <p className="text-xl text-gray-500">{subheading}</p>}
        </div>
      </section>

      <section className="py-24 px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl mx-auto">
          <div className="text-center mb-12">
            <Badge variant="secondary" className="mb-4 bg-blue-50 text-blue-700 border-blue-100">Open positions</Badge>
          </div>
          {openings.length === 0 ? (
            <p className="text-center text-sm text-gray-500">There are no open positions listed at the moment.</p>
          ) : (
            <div className="space-y-3">
              {openings.map((job) => (
                <div key={job.title} className="p-5 border border-gray-100 rounded-xl">
                  <h3 className="font-semibold text-gray-900">{job.title}</h3>
                  <div className="flex items-center gap-3 mt-1.5 flex-wrap">
                    {job.department && <span className="text-sm text-gray-500">{job.department}</span>}
                    {job.location && (
                      <span className="flex items-center gap-1 text-xs text-gray-400"><MapPin className="w-3 h-3" />{job.location}</span>
                    )}
                    {job.type && (
                      <span className="flex items-center gap-1 text-xs text-gray-400"><Clock className="w-3 h-3" />{job.type}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <Footer />
    </div>
  );
}
