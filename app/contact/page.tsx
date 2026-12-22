'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ClosingCta, HERO_OVERLAP, PageHero, Wrap } from '@/components/marketing/sections';
import { SupportChat } from '@/components/support/support-chat';
import { SuccessTick } from '@/components/ux/success-tick';
import { cn } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { ArrowRight } from 'lucide-react';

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
      setError(submitError.message || 'Request failed');
      return;
    }
    setSent(true);
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main id="main-content" className="pb-20 sm:pb-28">
        <PageHero
          title="Contact SocioVik"
          lead="Choosing a plan, checking a charge or trying to get a post live? Tell us what you need so we can point you to the right next step."
          overlap
        />

        <Wrap className={cn(HERO_OVERLAP, 'grid gap-6 lg:grid-cols-12 lg:gap-8')}>
          {/* Which team can help. Below the form on phones, so the form comes first. */}
          <div className="order-last animate-fade-up rounded-2xl bg-card p-5 shadow-float [animation-delay:120ms] sm:p-8 lg:order-none lg:col-span-5">
            <h2 className="text-2xl font-bold">Which team can help?</h2>
            <div className="mt-6 space-y-7">
              <div>
                <h3 className="text-lg font-semibold">General enquiries, sales, careers and media</h3>
                <p className="mt-1 text-base leading-relaxed text-muted-foreground">
                  Email <a href="mailto:hello@sociovik.com" className="font-semibold text-primary underline underline-offset-4">hello@sociovik.com</a>. Choosing a plan? Tell us how many brands, accounts and team members you manage, including anyone who needs to approve posts.
                </p>
              </div>
              <div>
                <h3 className="text-lg font-semibold">Technical support and billing</h3>
                <div className="mt-1 space-y-2 text-base leading-relaxed text-muted-foreground">
                  <p>
                    Email <a href="mailto:support@sociovik.com" className="font-semibold text-primary underline underline-offset-4">support@sociovik.com</a>. For a failed post, include the network, scheduled time, time zone and error message. For a billing issue, include your order ID. Please leave out card details and passwords.
                  </p>
                  <p>Support hours are Monday to Friday, 10 am to 6 pm IST (UTC+5:30). Outside these hours, meetings are available by appointment.</p>
                  <p>For quick answers, visit the <Link href="/help" className="font-semibold text-primary underline underline-offset-4">SocioVik Help Center</Link>.</p>
                </div>
              </div>
              <div>
                <h3 className="text-lg font-semibold">Privacy and data requests</h3>
                <p className="mt-1 text-base leading-relaxed text-muted-foreground">
                  Email <a href="mailto:privacy@sociovik.com" className="font-semibold text-primary underline underline-offset-4">privacy@sociovik.com</a> to ask about your data, request a copy or ask for deletion. Read our <Link href="/privacy" className="font-semibold text-primary underline underline-offset-4">Privacy Policy</Link> for details.
                </p>
              </div>
              <div>
                <h3 className="text-lg font-semibold">Legal questions and grievances</h3>
                <p className="mt-1 text-base leading-relaxed text-muted-foreground">
                  Contact DEEPAK SINGH RAWAT, Grievance Officer, at <a href="mailto:legal@sociovik.com" className="font-semibold text-primary underline underline-offset-4">legal@sociovik.com</a>.
                </p>
              </div>
              <div>
                <h3 className="text-lg font-semibold">Company details</h3>
                <p className="mt-1 text-base leading-relaxed text-muted-foreground">
                  Edworld Advertising Private Limited<br />
                  Principal place of business: 1104, Tower 3J, Orris Aster Court, Narsinghpur, Sector 85, Gurugram, Haryana 122012, India<br />
                  GSTIN 06AAICE2238D1Z0
                </p>
              </div>
            </div>
          </div>

          {/* Form */}
          <div className="min-w-0 lg:col-span-7">
            {sent ? (
              <div className="flex h-full animate-fade-up flex-col items-start justify-center rounded-2xl bg-success-soft px-6 py-16 shadow-float sm:px-12">
                <SuccessTick className="mb-6 h-14 w-14" />
                <p className="max-w-full break-words text-2xl font-bold">Your message is on its way. We’ll reply to the email address you entered.</p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="animate-fade-up space-y-6 rounded-2xl bg-card p-5 shadow-float sm:p-10">
                <h2 className="text-2xl font-bold">Send a message</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <Label htmlFor="name" className="text-sm font-semibold">Full name</Label>
                    <Input
                      id="name"
                      maxLength={100}
                      placeholder="Full name"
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
                      aria-describedby="email-help"
                      required
                    />
                    <p id="email-help" className="mt-1.5 text-sm text-muted-foreground">Use your account email if you have one.</p>
                  </div>
                </div>
                <div>
                  <Label htmlFor="subject" className="text-sm font-semibold">Subject</Label>
                  <Input
                    id="subject"
                    maxLength={200}
                    placeholder="What do you need help with?"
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
                    placeholder="What happened, and what did you expect?"
                    rows={5}
                    className="mt-2"
                    value={form.message}
                    onChange={(e) => setForm({ ...form, message: e.target.value })}
                    required
                  />
                </div>
                <p className="text-sm text-muted-foreground">
                  Please leave out passwords, verification codes and private client information. Our <Link href="/privacy" className="font-semibold text-primary underline underline-offset-4">Privacy Policy</Link> explains how we handle your message.
                </p>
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
                    Your message didn’t go through. Try again or email <a href="mailto:support@sociovik.com" className="underline underline-offset-4">support@sociovik.com</a>.
                  </p>
                )}
                <Button type="submit" size="lg" className="w-full" pending={loading}>Send Message</Button>
              </form>
            )}
          </div>
        </Wrap>
        <SupportChat className="px-4 pt-6 sm:px-6" />

        <div className="pt-16 sm:pt-24">
          <ClosingCta
            title="Prefer to explore on your own?"
            text="Try scheduling your first post in SocioVik."
            actions={
              <Button size="lg" asChild>
                <Link href="/signup">Start your free trial <ArrowRight className="ml-2 h-4 w-4" /></Link>
              </Button>
            }
            note="14-day free trial · Credit card required · Paid plans renew automatically."
          />
        </div>
      </main>

      <Footer />
    </div>
  );
}
