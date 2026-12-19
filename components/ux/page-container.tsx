import * as React from 'react';
import { cn } from '@/lib/utils';

const SIZES = {
  narrow: 'max-w-3xl',
  default: 'max-w-7xl',
  wide: 'max-w-[100rem]',
} as const;

interface PageContainerProps {
  children: React.ReactNode;
  className?: string;
  size?: keyof typeof SIZES;
}

export function PageContainer({ children, className, size = 'default' }: PageContainerProps) {
  return (
    <div className={cn('mx-auto w-full px-4 py-6 sm:px-6 lg:px-8 lg:py-8', SIZES[size], className)}>
      {children}
    </div>
  );
}
