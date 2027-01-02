import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-none text-[13px] font-medium tracking-[-0.01em] transition-[color,background-color,border-color,transform] duration-150 active:scale-[0.985] motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-cobalt focus-visible:ring-offset-2 focus-visible:ring-offset-fs-canvas disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
  {
    variants: {
      variant: {
        default:
          'bg-fs-teal-deep text-[#F4F2E8] border border-fs-teal-deep hover:bg-fs-teal-deep-hover dark:text-[#061529] dark:border-fs-teal-deep font-medium',
        authority:
          'bg-[#0755B5] text-[#F4F2E8] border border-[#0755B5] hover:bg-[#054494] dark:bg-[#F4F2E8] dark:text-[#061529] dark:border-[#F4F2E8] dark:hover:bg-[#E2DFD0]',
        inverse:
          'bg-[#F4F2E8] text-[#0755B5] border border-[#F4F2E8] hover:bg-[#EAE6D7] dark:bg-[#F4F2E8] dark:text-[#061529]',
        signal:
          'bg-fs-mint text-[#073B80] border border-fs-guide-strong hover:bg-[#BBD2F2] dark:text-[#E6F0FD] dark:hover:bg-[#235291]',
        secondary:
          'bg-fs-surface-subtle text-fs-ink border border-fs-border hover:bg-[#DFDAC8] dark:hover:bg-[#193B6B]',
        outline:
          'border border-fs-guide-strong bg-transparent text-fs-ink hover:bg-fs-cobalt-soft/60 dark:hover:bg-fs-surface-subtle',
        ghost:
          'text-fs-ink-muted hover:bg-fs-surface-subtle hover:text-fs-ink border border-transparent',
        destructive:
          'bg-fs-critical text-[#F4F2E8] border border-fs-critical hover:bg-[#911B29] dark:bg-[#DC4A57] dark:hover:bg-[#C83D4A]',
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
