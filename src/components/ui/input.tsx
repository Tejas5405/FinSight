import * as React from 'react';
import { cn } from '../../lib/utils';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type, ...props }, ref) => {
  return (
    <input
      type={type}
      className={cn(
        'flex h-10 w-full rounded-md border border-[#DDD9CD] bg-[#FFFFFF] px-3 py-2 text-sm text-[#171D19] placeholder:text-[#6E7871] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245C46] dark:focus-visible:ring-[#C9E879] disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#27322D] dark:bg-[#111714] dark:text-[#ECEAE2] dark:placeholder:text-[#7E8981]',
        className
      )}
      ref={ref}
      {...props}
    />
  );
});
Input.displayName = 'Input';

export function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'animate-pulse rounded-md bg-[#E3DFD3] dark:bg-[#222D28]',
        className
      )}
      {...props}
    />
  );
}
