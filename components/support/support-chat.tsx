'use client';

import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ToastAction } from '@/components/ui/toast';
import { useConsent } from '@/components/consent/cookie-consent';
import { toast } from '@/hooks/use-toast';
import { useAuth } from '@/lib/auth-context';
import { callEdge } from '@/lib/social';
import { cn } from '@/lib/utils';
import { whatsappLink } from '@/lib/whatsapp';
import { createSupportChat, pageBrowser, readChatConfig, type ChatIdentity } from '@/lib/support-chat';
import { OPEN_BOT_EVENT } from '@/lib/support-bot';

const config = readChatConfig(process.env.NEXT_PUBLIC_TAWK_PROPERTY_ID, process.env.NEXT_PUBLIC_TAWK_WIDGET_ID);

// One chat for the whole site: the widget script cannot be loaded twice.
const chat = createSupportChat({
  config,
  browser: pageBrowser,
  getIdentity: async () => {
    const { email, hash, name, error } = await callEdge<Partial<ChatIdentity>>('support-identity', {});
    return !error && email && hash ? { email, hash, name } : null;
  },
});

/** Runs once the page has loaded and the browser has nothing else to do. Returns a cancel function. */
function whenIdle(run: () => void): () => void {
  let cancel = () => {};
  const wait = () => {
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(run, { timeout: 5000 });
      cancel = () => window.cancelIdleCallback(id);
    } else {
      const id = window.setTimeout(run, 2000);
      cancel = () => window.clearTimeout(id);
    }
  };
  if (document.readyState === 'complete') {
    wait();
  } else {
    window.addEventListener('load', wait, { once: true });
    cancel = () => window.removeEventListener('load', wait);
  }
  return () => cancel();
}

/**
 * Support chat for the page it is on. Large screens get the floating bubble. Small screens get
 * this button at the end of the page instead, because a bubble would cover the bottom buttons.
 */
export function SupportChat({ className }: { className?: string }) {
  const { user, loading } = useAuth();
  const userId = user?.id ?? null;
  const [ready, setReady] = useState(false);
  // The widget is a third party: loaded only with consent, and removed when it is withdrawn.
  const allowed = useConsent()?.marketing === true;

  useEffect(() => {
    const small = window.matchMedia('(max-width: 1023px)');
    const update = () => chat.setCompact(small.matches);
    update();
    small.addEventListener('change', update);
    const stopReady = chat.subscribe(() => setReady(chat.isReady()));
    const stopReplies = chat.onReply(() => {
      toast({
        title: 'Support has replied',
        action: <ToastAction altText="Open the support chat" onClick={chat.open}>Open chat</ToastAction>,
      });
    });
    return () => {
      small.removeEventListener('change', update);
      stopReady();
      stopReplies();
    };
  }, []);

  useEffect(() => {
    if (loading || !allowed) return;
    const cancel = whenIdle(() => { chat.enter(userId); });
    return () => {
      cancel();
      chat.leave();
    };
  }, [loading, userId, allowed]);

  const whatsapp = whatsappLink(process.env.NEXT_PUBLIC_WHATSAPP_NUMBER);
  // Without the live chat widget, the site's own assistant answers. Its bubble is hidden on small
  // screens in the app, so this button opens it there.
  const assistant = !config || !allowed;
  if (!ready && !whatsapp && !assistant) return null;

  return (
    <div className={cn('flex flex-wrap items-center justify-center gap-3', (ready || assistant) && !whatsapp && 'lg:hidden', className)}>
      {assistant && (
        <Button type="button" variant="outline" className="lg:hidden" onClick={() => window.dispatchEvent(new Event(OPEN_BOT_EVENT))}>
          <MessageCircle className="mr-2 h-4 w-4" aria-hidden="true" />
          Ask the assistant
        </Button>
      )}
      {ready && (
        <Button type="button" variant="outline" className="lg:hidden" onClick={chat.open}>
          <MessageCircle className="mr-2 h-4 w-4" aria-hidden="true" />
          Chat with support
        </Button>
      )}
      {whatsapp && (
        <Button asChild variant="outline">
          <a href={whatsapp} target="_blank" rel="noopener noreferrer">
            <MessageCircle className="mr-2 h-4 w-4" aria-hidden="true" />
            Chat on WhatsApp
          </a>
        </Button>
      )}
    </div>
  );
}
