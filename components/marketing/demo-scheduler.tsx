'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowLeft, CalendarDays, Clock, Globe, Phone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { SuccessTick } from '@/components/ux/success-tick';
import { photoUrl } from '@/components/marketing/sections';
import { DEMO_MINUTES, type DemoErrors, type DemoForm, demoErrors, demoRange, demoSlots, firstDemoDay, isDemoDay } from '@/lib/demo-request';
import { publicCall } from '@/lib/public-call';
import { useAuth } from '@/lib/auth-context';
import { cn } from '@/lib/utils';

const EMPTY: DemoForm = { name: '', email: '', phone: '', company: '', note: '' };
const timeLabel = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const dayLabel = (d: Date) => d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

const PARTS = [
  { label: 'Morning', has: (hour: number) => hour < 12 },
  { label: 'Afternoon', has: (hour: number) => hour >= 12 },
];

const SHOWN = ['Write one post and send it to several networks', 'Plan a month in the calendar', 'Approve the work of your team and clients', 'Read and share performance reports'];

export function DemoScheduler() {
  // Set after loading: the server does not know the visitor's date and time zone.
  const [now, setNow] = useState<Date | null>(null);
  const [zone, setZone] = useState('');
  const [day, setDay] = useState<Date | undefined>();
  const [slot, setSlot] = useState<Date | null>(null);
  const [step, setStep] = useState<'time' | 'details' | 'done'>('time');
  const [form, setForm] = useState(EMPTY);
  const [website, setWebsite] = useState('');
  const [errors, setErrors] = useState<DemoErrors>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const { user, profile } = useAuth();
  const requestId = useRef('');
  const heading = useRef<HTMLHeadingElement>(null);
  const times = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const today = new Date();
    setNow(today);
    setDay(firstDemoDay(today)); // times are visible at once
    setZone(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  }, []);

  // Someone who is signed in does not type these again.
  useEffect(() => {
    setForm((f) => ({ ...f, name: f.name || profile?.full_name || '', email: f.email || user?.email || '' }));
  }, [user, profile]);

  const goTo = (next: typeof step) => {
    setStep(next);
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: 'nearest' });
    });
  };

  const pickDay = (next: Date | undefined) => {
    if (!next) return;
    setDay(next);
    setSlot(null);
    // On phones the times are below the calendar.
    if (window.matchMedia('(max-width: 1279px)').matches) {
      requestAnimationFrame(() => times.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  };

  const change = (key: keyof DemoForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm({ ...form, [key]: e.target.value });
    if (errors[key]) setErrors({ ...errors, [key]: undefined });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slot || sending) return;
    const found = demoErrors(form);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(`demo-${first}`)?.focus();
      return;
    }
    // Kept for another try, so the team does not get the same request twice.
    requestId.current ||= crypto.randomUUID();
    setSending(true);
    setFailed(null);
    const res = await publicCall<{ sent: boolean }>('demo-request', {
      ...form, website, startsAt: slot.toISOString(), timezone: zone, requestId: requestId.current,
    });
    setSending(false);
    if (!res.sent) return setFailed(res.error ?? 'Something went wrong. Please try again.');
    goTo('done');
  };

  const slots = day && now ? demoSlots(day, now) : [];
  const range = now ? demoRange(now) : null;

  return (
    <div className="animate-fade-up overflow-hidden rounded-2xl bg-card shadow-float lg:grid lg:grid-cols-[20rem_1fr]">
      {/* What the visitor books */}
      <div className="flex flex-col border-b border-border bg-muted/60 lg:border-b-0 lg:border-r">
        <div className="relative hidden h-48 lg:block">
          <Image src={photoUrl('1573497019940-1c28c88b4f3e', 800)} alt="A smiling woman with short curly hair" fill priority sizes="320px" className="object-cover object-[45%_25%]" />
        </div>
        <div className="p-5 sm:p-8 lg:p-7">
          <p className="text-xl font-bold">Product demo</p>
          <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-3 text-sm font-medium lg:flex-col">
            <li className="flex items-center gap-2.5"><Clock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{DEMO_MINUTES} minutes, free</li>
            <li className="flex items-center gap-2.5"><Phone className="h-4 w-4 text-muted-foreground" aria-hidden="true" />We call you to confirm</li>
            {slot && step !== 'time' && (
              <li className="flex items-start gap-2.5 text-primary">
                <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{dayLabel(slot)}<br />{timeLabel(slot)}</span>
              </li>
            )}
          </ul>
          <div className="mt-7 hidden border-t border-border pt-6 lg:block">
            <p className="text-sm font-semibold">What we can show you</p>
            <ul className="mt-3 space-y-2.5 text-sm text-muted-foreground">
              {SHOWN.map((text) => <li key={text}>{text}</li>)}
            </ul>
          </div>
        </div>
      </div>

      <div className="min-w-0 p-5 sm:p-8">
        {step === 'time' && (
          <div className="animate-fade-in">
            <h2 ref={heading} tabIndex={-1} className="text-2xl font-bold focus:outline-none">Choose a day and a time</h2>
            <div className="mt-6 gap-12 xl:grid xl:grid-cols-[minmax(0,1fr)_20rem]">
              <div>
                {now && range ? (
                  <Calendar
                    mode="single"
                    selected={day}
                    onSelect={pickDay}
                    defaultMonth={range.from}
                    fromMonth={range.from}
                    toMonth={range.to}
                    disabled={(d) => !isDemoDay(d, now)}
                    showOutsideDays={false}
                    weekStartsOn={1}
                    className="p-0"
                    classNames={{
                      months: 'w-full', month: 'w-full space-y-5', caption_label: 'text-base font-semibold',
                      nav_button_previous: 'absolute left-0', nav_button_next: 'absolute right-0',
                      nav_button: 'inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      head_row: 'grid grid-cols-7', head_cell: 'text-center text-xs font-medium text-muted-foreground',
                      row: 'mt-1 grid grid-cols-7', cell: 'flex justify-center p-0',
                      day: 'h-10 w-10 rounded-full sm:h-11 sm:w-11 bg-accent text-sm font-semibold text-accent-foreground transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                      day_selected: '!bg-primary !text-primary-foreground', day_today: '',
                      day_disabled: '!bg-transparent !font-normal !text-muted-foreground/60 pointer-events-none',
                    }}
                  />
                ) : <div className="h-[22rem] animate-pulse rounded-xl bg-muted" role="status" aria-label="Loading the calendar" />}
                <p className="mt-5 flex items-center gap-2 text-sm text-muted-foreground">
                  <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />{zone ? `Times in ${zone.replace(/_/g, ' ')}` : 'Your time zone'}
                </p>
              </div>

              <div ref={times} className="mt-8 scroll-mt-[116px] border-t border-border pt-6 xl:mt-0 xl:border-t-0 xl:pt-0" aria-live="polite">
                {day ? (
                  <div key={day.toDateString()} className="animate-fade-in">
                    <p className="mb-4 text-base font-semibold xl:flex xl:h-10 xl:items-center">{dayLabel(day)}</p>
                    <div className="space-y-5">
                      {PARTS.map((part) => (
                        <div key={part.label} role="group" aria-label={part.label}>
                          <p className="mb-2 text-xs font-medium text-muted-foreground">{part.label}</p>
                          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 xl:grid-cols-3">
                            {slots.filter((s) => part.has(s.getHours())).map((s) => (
                              <button
                                key={s.getTime()}
                                type="button"
                                onClick={() => { setSlot(s); goTo('details'); }}
                                className={cn(
                                  'h-11 shrink-0 rounded-lg border text-sm font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                  slot?.getTime() === s.getTime() ? 'border-primary bg-primary text-primary-foreground' : 'border-primary/40 text-primary hover:border-primary hover:bg-accent'
                                )}
                              >
                                {timeLabel(s)}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : <p className="text-sm text-muted-foreground">Choose a day to see the times.</p>}
              </div>
            </div>
          </div>
        )}

        {step === 'details' && slot && (
          <form onSubmit={submit} noValidate className="animate-fade-in">
            <button type="button" onClick={() => goTo('time')} className="-ml-1 mb-4 inline-flex items-center gap-1.5 rounded px-1 py-1 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />Change time
            </button>
            <h2 ref={heading} tabIndex={-1} className="text-2xl font-bold focus:outline-none">Your details</h2>
            <p className="mt-1 text-muted-foreground">{dayLabel(slot)} at {timeLabel(slot)}</p>
            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              <Field id="name" label="Name" error={errors.name}>
                <Input id="demo-name" autoComplete="name" maxLength={100} value={form.name} onChange={change('name')} className="h-12" {...invalid('name', errors)} />
              </Field>
              <Field id="email" label="Email" error={errors.email}>
                <Input id="demo-email" type="email" autoComplete="email" maxLength={254} value={form.email} onChange={change('email')} className="h-12" {...invalid('email', errors)} />
              </Field>
              <Field id="phone" label="Phone number" error={errors.phone}>
                <Input id="demo-phone" type="tel" autoComplete="tel" maxLength={30} placeholder="+91 98765 43210" value={form.phone} onChange={change('phone')} className="h-12" {...invalid('phone', errors)} />
              </Field>
              <Field id="company" label="Company" optional>
                <Input id="demo-company" autoComplete="organization" maxLength={120} value={form.company} onChange={change('company')} className="h-12" />
              </Field>
              <Field id="note" label="Note or question" optional className="sm:col-span-2">
                <Textarea id="demo-note" rows={4} maxLength={1000} placeholder="What would you like to see?" value={form.note} onChange={change('note')} />
              </Field>
            </div>
            {/* Hidden from people; a request with this filled in is ignored. */}
            <div className="hidden" aria-hidden="true">
              <label htmlFor="demo-website">Leave this empty</label>
              <input id="demo-website" name="website" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
            </div>
            {failed && <p role="alert" className="mt-5 rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{failed}</p>}
            <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center">
              <Button type="submit" size="lg" pending={sending} className="w-full sm:w-auto">Schedule event</Button>
              <p className="text-sm text-muted-foreground">
                We use your details only to arrange the demo. <Link href="/privacy" className="font-medium text-foreground underline underline-offset-2">Privacy policy</Link>
              </p>
            </div>
          </form>
        )}

        {step === 'done' && slot && (
          <div className="flex h-full min-h-[24rem] animate-fade-up flex-col items-start justify-center">
            <SuccessTick className="mb-6 h-14 w-14" />
            <h2 ref={heading} tabIndex={-1} className="text-3xl font-bold focus:outline-none">Your request is with us</h2>
            <p className="mt-3 max-w-md text-lg">
              You asked for {dayLabel(slot)} at {timeLabel(slot)}. We will call or email you to confirm the time.
            </p>
            <p className="mt-2 break-all text-muted-foreground">{form.email}, {form.phone}</p>
            <Button variant="outline" className="mt-8" asChild><Link href="/">Back to the home page</Link></Button>
          </div>
        )}
      </div>
    </div>
  );
}

function invalid(key: keyof DemoForm, errors: DemoErrors) {
  return errors[key] ? { 'aria-invalid': true, 'aria-describedby': `demo-${key}-error` } : {};
}

interface FieldProps {
  id: keyof DemoForm;
  label: string;
  optional?: boolean;
  error?: string;
  className?: string;
  children: React.ReactNode;
}

function Field({ id, label, optional, error, className, children }: FieldProps) {
  return (
    <div className={className}>
      <Label htmlFor={`demo-${id}`} className="mb-2 block text-sm font-semibold">
        {label}{optional && <span className="font-normal text-muted-foreground"> (optional)</span>}
      </Label>
      {children}
      {error && <p id={`demo-${id}-error`} className="mt-1.5 text-sm text-destructive">{error}</p>}
    </div>
  );
}
