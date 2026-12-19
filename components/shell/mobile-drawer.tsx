'use client';

import { useEffect, type ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';

interface MobileDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Read by screen readers as the name of the dialog. */
  title: string;
  /** The button that opens the drawer. Focus returns to it on close. */
  trigger: ReactNode;
  /** Viewport width (px) from which the full navigation is shown and the drawer is not needed. */
  closeFrom: number;
  children: ReactNode;
}

/** Off-canvas navigation. It is unmounted while closed, so its links are never in the tab order. */
export function MobileDrawer({ open, onOpenChange, title, trigger, closeFrom, children }: MobileDrawerProps) {
  // Without this, widening the window would leave the page locked behind an open drawer.
  useEffect(() => {
    if (!open) return;
    const query = window.matchMedia(`(min-width: ${closeFrom}px)`);
    const onChange = () => { if (query.matches) onOpenChange(false); };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [open, closeFrom, onOpenChange]);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-sidebar/60 duration-200 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 motion-reduce:animate-none" />
        <DialogPrimitive.Content
          aria-modal="true"
          aria-describedby={undefined}
          className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] bg-sidebar shadow-float duration-300 ease-out-soft focus:outline-none data-[state=closed]:duration-200 data-[state=closed]:ease-in data-[state=open]:animate-in data-[state=open]:slide-in-from-left data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left motion-reduce:animate-none"
        >
          <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
