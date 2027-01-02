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
        'flex h-9 w-full rounded-none border border-fs-border bg-fs-surface px-3 py-1.5 text-sm text-fs-ink placeholder:text-fs-ink-muted/75 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-cobalt focus-visible:border-fs-cobalt disabled:cursor-not-allowed disabled:opacity-50',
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
        'animate-pulse rounded-none bg-fs-surface-subtle',
        className
      )}
      {...props}
    />
  );
}
