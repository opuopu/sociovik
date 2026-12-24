'use client';

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import {
  ACCEPT_ALL, CONSENT_CHANGE_EVENT, CONSENT_OPEN_EVENT, readConsent, REJECT_ALL, saveConsent, type ConsentChoice,
} from '@/lib/consent';

/** What the visitor allowed. Null until a choice is made, and during the first render. */
export function useConsent(): ConsentChoice | null {
  const [consent, setConsent] = useState<ConsentChoice | null>(null);
  useEffect(() => {
    setConsent(readConsent());
    const change = (event: Event) => setConsent((event as CustomEvent<ConsentChoice>).detail);
    window.addEventListener(CONSENT_CHANGE_EVENT, change);
    return () => window.removeEventListener(CONSENT_CHANGE_EVENT, change);
  }, []);
  return consent;
}

const OPTIONS: { key: keyof ConsentChoice | 'necessary'; label: string; help: string }[] = [
  { key: 'necessary', label: 'Necessary', help: 'Keeps you signed in and remembers this choice. Always on.' },
  { key: 'analytics', label: 'Analytics', help: 'Helps measure how the service is used.' },
  { key: 'marketing', label: 'Marketing and support chat', help: 'Loads the live chat widget from a third party.' },
];

/** The cookie banner at the bottom left and its settings panel. Mounted once for the whole site. */
export function CookieConsent() {
  const pathname = usePathname() || '/';
  const [asking, setAsking] = useState(false);
  const [settings, setSettings] = useState(false);
  const [draft, setDraft] = useState<ConsentChoice>(REJECT_ALL);
  const id = useId();

  const openSettings = () => {
    const saved = readConsent();
    setDraft(saved ? { analytics: saved.analytics, marketing: saved.marketing } : REJECT_ALL);
    setSettings(true);
  };

  useEffect(() => {
    setAsking(readConsent() === null);
    window.addEventListener(CONSENT_OPEN_EVENT, openSettings);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, openSettings);
  }, []);

  const choose = (choice: ConsentChoice) => {
    saveConsent(choice);
    setAsking(false);
    setSettings(false);
  };

  // Pages opened from an outside link to finish one task.
  if (/^\/(approve|oauth)(\/|$)/.test(pathname)) return null;

  return (
    <>
      {asking && !settings && (
        // Above the support bubble on small screens. Below the open chat window (z-40).
        <div
          role="dialog"
          aria-labelledby={`${id}-title`}
          className="fixed bottom-20 left-4 right-4 z-[39] max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-2xl border border-border bg-background p-5 text-foreground shadow-2xl sm:bottom-4 sm:right-auto sm:w-[26.25rem] print:hidden"
        >
          <div className="flex items-start justify-between gap-3">
            <h2 id={`${id}-title`} className="text-base font-bold">Use of Cookies</h2>
            <button
              type="button"
              onClick={() => choose(REJECT_ALL)}
              aria-label="Reject non-essential cookies and close"
              className="-mr-2 -mt-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            We use cookies to deliver our services, analyze traffic, and improve your experience.{' '}
            <Link href="/privacy" className="font-medium text-primary underline underline-offset-2">View our privacy policy.</Link>
          </p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={openSettings}>Customize</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => choose(REJECT_ALL)}>Reject All</Button>
            <Button type="button" size="sm" onClick={() => choose(ACCEPT_ALL)}>Accept All</Button>
          </div>
        </div>
      )}

      <Dialog open={settings} onOpenChange={setSettings}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Cookie settings</DialogTitle>
            <DialogDescription>Choose which cookies SocioVik may use.</DialogDescription>
          </DialogHeader>
          <ul className="space-y-4">
            {OPTIONS.map((option) => (
              <li key={option.key} className="flex items-start justify-between gap-4">
                <div>
                  <label htmlFor={`${id}-${option.key}`} className="text-sm font-semibold">{option.label}</label>
                  <p className="text-sm text-muted-foreground">{option.help}</p>
                </div>
                <Switch
                  id={`${id}-${option.key}`}
                  disabled={option.key === 'necessary'}
                  checked={option.key === 'necessary' || draft[option.key]}
                  onCheckedChange={(on) => setDraft((current) => ({ ...current, [option.key]: on }))}
                />
              </li>
            ))}
          </ul>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => choose(draft)}>Save choices</Button>
            <Button type="button" onClick={() => choose(ACCEPT_ALL)}>Accept All</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
