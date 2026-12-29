import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-md text-sm font-medium transition-[color,background-color,border-color,transform] duration-150 active:scale-[0.985] motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-teal focus-visible:ring-offset-2 focus-visible:ring-offset-fs-canvas disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
  {
    variants: {
      variant: {
        default:
          'bg-fs-teal-deep text-white hover:bg-fs-teal-deep-hover dark:text-[#0B1220] font-medium',
        authority:
          'bg-[#111C2E] text-white hover:bg-[#1E2E47] dark:bg-[#EDF3FA] dark:text-[#0B1220] dark:hover:bg-[#D5E1EE]',
        signal:
          'bg-fs-mint text-[#0B1220] hover:bg-[#93E0C9] border border-[#087F75]/20 dark:text-[#E3F9F2] dark:hover:bg-[#255D5E] dark:border-[#3CCBC0]/30',
        secondary:
          'bg-fs-surface-subtle text-fs-ink border border-fs-border hover:bg-[#E2E9F0] dark:hover:bg-[#203149]',
        outline:
          'border border-fs-border bg-fs-surface text-fs-ink hover:bg-fs-surface-subtle',
        ghost:
          'text-fs-ink-muted hover:bg-fs-surface-subtle hover:text-fs-ink',
        destructive:
          'bg-fs-critical text-white hover:bg-[#982530] dark:bg-[#DC4A57] dark:hover:bg-[#C83D4A]',
      },
      size: {
        default: 'h-9 px-3.5 py-2',
        sm: 'h-8 px-3 text-xs',
        lg: 'h-11 px-5 text-sm',
        icon: 'h-9 w-9 p-0',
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
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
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
