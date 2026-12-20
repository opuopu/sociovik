import * as React from 'react';
import { cn } from '@/lib/utils';

/** The content width and side padding of every signed-in page. Section tabs use it too, so edges line up. */
export const PAGE_WIDTH = 'mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8';

interface PageContainerProps {
  children: React.ReactNode;
  className?: string;
}

export function PageContainer({ children, className }: PageContainerProps) {
  return (
    <div className={cn(PAGE_WIDTH, 'py-6 lg:py-8', className)}>
      {children}
    </div>
  );
}
