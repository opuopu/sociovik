'use client';

import { useState } from 'react';
import Image from 'next/image';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { HERO_OVERLAP, PageHero, Wrap, photoUrl } from '@/components/marketing/sections';
import { SupportChat } from '@/components/support/support-chat';
import { SuccessTick } from '@/components/ux/success-tick';
import { cn } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { Mail } from 'lucide-react';

export default function ContactPage() {
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', email: '', subject: '', message: '', website: '' });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const { error: submitError } = await supabase.rpc('submit_contact_message', {
      p_name: form.name,
      p_email: form.email,
      p_subject: form.subject,
      p_message: form.message,
      p_website: form.website,
    });
    setLoading(false);
    if (submitError) {
      setError(submitError.message || 'Please check your connection and try again');
      return;
    }
    setSent(true);
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content" className="pb-20 sm:pb-28">
        <PageHero title="Get in touch" lead="Have a question or need help? Send us a message." overlap />

        <Wrap className={cn(HERO_OVERLAP, 'grid gap-6 lg:grid-cols-12 lg:gap-8')}>
          {/* Info. Below the form on phones, so the form comes first. */}
          <div className="relative order-last animate-fade-up overflow-hidden rounded-2xl bg-accent [animation-delay:120ms] lg:order-none lg:col-span-5 lg:shadow-float">
            <Image
              src={photoUrl('1573497019940-1c28c88b4f3e', 1200)}
              alt="A smiling woman with short curly hair"
              fill
              sizes="(min-width: 1280px) 490px, (min-width: 1024px) 40vw, 1px"
              className="photo-settle hidden object-cover object-[45%_50%] lg:block"
            />
            {[
              { icon: Mail, title: 'Email', value: 'support@sociovik.com', sub: 'For general inquiries' },
            ].map((item) => (
              <div key={item.title} className="flex items-start gap-4 p-5 lg:absolute lg:inset-x-5 lg:bottom-5 lg:rounded-xl lg:bg-card lg:shadow-float">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-card text-accent-foreground lg:bg-accent">
                  <item.icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm text-muted-foreground">{item.title}</p>
                  <p className="break-words text-lg font-semibold">{item.value}</p>
                  <p className="text-sm text-muted-foreground">{item.sub}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Form */}
          <div className="min-w-0 lg:col-span-7">
            {sent ? (
              <div className="flex h-full animate-fade-up flex-col items-start justify-center rounded-2xl bg-success-soft px-6 py-16 shadow-float sm:px-12">
                <SuccessTick className="mb-6 h-14 w-14" />
                <h2 className="mb-2 text-3xl font-bold">Message sent</h2>
                <p className="max-w-full break-words text-lg">We received your message and will reply to {form.email}.</p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="animate-fade-up space-y-6 rounded-2xl bg-card p-5 shadow-float sm:p-10">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <Label htmlFor="name" className="text-sm font-semibold">Full name</Label>
                    <Input
                      id="name"
                      maxLength={100}
                      placeholder="Your name"
                      className="mt-2 h-12"
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="email" className="text-sm font-semibold">Email address</Label>
                    <Input
                      id="email"
                      maxLength={254}
                      type="email"
                      placeholder="you@example.com"
                      className="mt-2 h-12"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      required
                    />
                  </div>
                </div>
                <div>
                  <Label htmlFor="subject" className="text-sm font-semibold">Subject</Label>
                  <Input
                    id="subject"
                    maxLength={200}
                    placeholder="How can we help?"
                    className="mt-2 h-12"
                    value={form.subject}
                    onChange={(e) => setForm({ ...form, subject: e.target.value })}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="message" className="text-sm font-semibold">Message</Label>
                  <Textarea
                    id="message"
                    minLength={10}
                    maxLength={5000}
                    placeholder="Describe your question or issue..."
                    rows={5}
                    className="mt-2"
                    value={form.message}
                    onChange={(e) => setForm({ ...form, message: e.target.value })}
                    required
                  />
                </div>
                {/* Hidden from people; bots that fill it in are refused. */}
                <div className="hidden" aria-hidden="true">
                  <label htmlFor="website">Leave this empty</label>
                  <input
                    id="website"
                    name="website"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={form.website}
                    onChange={(e) => setForm({ ...form, website: e.target.value })}
                  />
                </div>
                {error && (
                  <p role="alert" className="rounded-lg bg-destructive-soft px-4 py-3 text-sm font-medium text-destructive">
                    Your message was not sent. {error}.
                  </p>
                )}
                <Button type="submit" size="lg" className="w-full" pending={loading}>Send message</Button>
              </form>
            )}
          </div>
        </Wrap>
        <SupportChat className="px-4 pt-6 sm:px-6" />
      </main>

      <Footer />
    </div>
  );
}
