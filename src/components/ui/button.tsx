import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-md text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245C46] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F3F1E9] dark:focus-visible:ring-[#C9E879] dark:focus-visible:ring-offset-[#0F1412] disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
  {
    variants: {
      variant: {
        default:
          'bg-[#245C46] text-white hover:bg-[#1C4937] dark:bg-[#3B8E6C] dark:text-[#0F1412] dark:hover:bg-[#49A67F]',
        signal:
          'bg-[#C9E879] text-[#171D19] hover:bg-[#BCE063] border border-[#171D19]/15',
        secondary:
          'bg-[#ECE9DF] text-[#171D19] border border-[#DDD9CD] hover:bg-[#E2DFD3] dark:bg-[#1D2723] dark:text-[#ECEAE2] dark:border-[#27322D] dark:hover:bg-[#24302B]',
        outline:
          'border border-[#DDD9CD] bg-[#FFFFFF] text-[#171D19] hover:bg-[#ECE9DF]/70 dark:border-[#27322D] dark:bg-[#161D1A] dark:text-[#ECEAE2] dark:hover:bg-[#1D2723]',
        ghost:
          'text-[#525C55] hover:bg-[#ECE9DF]/80 hover:text-[#171D19] dark:text-[#A2ACA5] dark:hover:bg-[#1D2723] dark:hover:text-[#ECEAE2]',
        destructive:
          'bg-[#B91C1C] text-white hover:bg-[#991B1B] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C]',
      },
      size: {
        default: 'h-10 px-4 py-2',
        sm: 'h-9 px-3.5 text-xs',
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
