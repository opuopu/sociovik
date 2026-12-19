import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';

import { Spinner } from '@/components/ux/spinner';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'relative inline-flex items-center justify-center whitespace-nowrap rounded-lg text-sm font-semibold ring-offset-background transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-150 ease-out active:duration-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary-hover',
        destructive:
          'bg-destructive text-destructive-foreground hover:bg-destructive-hover',
        outline:
          'border border-input bg-background hover:border-accent-foreground/30 hover:bg-accent hover:text-accent-foreground',
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-accent hover:text-accent-foreground',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        brand: 'bg-brand text-brand-foreground hover:bg-brand-hover',
        success:
          'bg-success text-success-foreground hover:bg-success-hover',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-10 px-4 py-2 sm:px-5',
        sm: 'h-9 px-3.5',
        lg: 'h-12 px-7 text-base',
        icon: 'h-10 w-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /** Work is running: shows a spinner, keeps the width and blocks clicks. Not used with asChild. */
  pending?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, pending = false, ...props }, ref) => {
    if (pending && !asChild) {
      const { children, ...rest } = props;
      return (
        <button
          ref={ref}
          {...rest}
          disabled
          aria-busy="true"
          className={cn(buttonVariants({ variant, size }), 'disabled:opacity-80', className)}
        >
          {/* The label stays in place, unseen, so the width does not change. */}
          <span className="inline-flex items-center justify-center opacity-0 [gap:inherit]">{children}</span>
          <span className="absolute inset-0 flex animate-fade-in items-center justify-center">
            <Spinner className="h-4 w-4 text-current" />
          </span>
        </button>
      );
    }
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';

export { Button, buttonVariants };
