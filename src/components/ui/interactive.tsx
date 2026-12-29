import * as React from 'react';
import { cn } from '../../lib/utils';

/**
 * Zero-dependency interactive primitives inspired by free MIT patterns
 * (subtle pointer-tracking spotlight sheen, restrained 3D showcase tilt,
 * and lightweight compositor reveal).
 *
 * Strict workstation guardrails:
 * - Zero React re-renders on pointermove (CSS custom properties only).
 * - Automatically disabled on coarse/touch pointers and prefers-reduced-motion.
 * - Never applied to data tables, charts, monetary KPIs, findings, forms, or buttons.
 */

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isFinePointer(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

export interface SpotlightCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
}

export const SpotlightCard = React.forwardRef<HTMLDivElement, SpotlightCardProps>(
  ({ className, onPointerMove, onPointerLeave, children, ...props }, ref) => {
    const innerRef = React.useRef<HTMLDivElement | null>(null);

    const setRefs = React.useCallback(
      (node: HTMLDivElement | null) => {
        innerRef.current = node;
        if (typeof ref === 'function') {
          ref(node);
        } else if (ref) {
          ref.current = node;
        }
      },
      [ref]
    );

    const handleMove = React.useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        onPointerMove?.(e);
        const el = innerRef.current;
        if (!el || !isFinePointer() || prefersReducedMotion()) return;
        const rect = el.getBoundingClientRect();
        el.style.setProperty('--spot-x', `${e.clientX - rect.left}px`);
        el.style.setProperty('--spot-y', `${e.clientY - rect.top}px`);
        el.style.setProperty('--spot-opacity', '1');
      },
      [onPointerMove]
    );

    const handleLeave = React.useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        onPointerLeave?.(e);
        const el = innerRef.current;
        if (!el) return;
        el.style.setProperty('--spot-opacity', '0');
      },
      [onPointerLeave]
    );

    return (
      <div
        ref={setRefs}
        onPointerMove={handleMove}
        onPointerLeave={handleLeave}
        className={cn('fs-spotlight-card', className)}
        {...props}
      >
        {children}
      </div>
    );
  }
);
SpotlightCard.displayName = 'SpotlightCard';

export interface TiltFrameProps extends React.HTMLAttributes<HTMLDivElement> {
  maxTiltDeg?: number;
  children: React.ReactNode;
}

export function TiltFrame({
  maxTiltDeg = 2.5,
  className,
  onPointerMove,
  onPointerLeave,
  children,
  ...props
}: TiltFrameProps) {
  const frameRef = React.useRef<HTMLDivElement | null>(null);

  const handleMove = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      onPointerMove?.(e);
      const el = frameRef.current;
      if (!el || !isFinePointer() || prefersReducedMotion()) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const px = (e.clientX - rect.left) / rect.width - 0.5;
      const py = (e.clientY - rect.top) / rect.height - 0.5;
      const rotateY = px * maxTiltDeg * 2;
      const rotateX = -py * maxTiltDeg * 2;
      el.style.setProperty('--tilt-rx', `${rotateX.toFixed(2)}deg`);
      el.style.setProperty('--tilt-ry', `${rotateY.toFixed(2)}deg`);
    },
    [maxTiltDeg, onPointerMove]
  );

  const handleLeave = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      onPointerLeave?.(e);
      const el = frameRef.current;
      if (!el) return;
      el.style.setProperty('--tilt-rx', '0deg');
      el.style.setProperty('--tilt-ry', '0deg');
    },
    [onPointerLeave]
  );

  return (
    <div
      ref={frameRef}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      className={cn('fs-tilt-frame', className)}
      {...props}
    >
      {children}
    </div>
  );
}

export interface RevealProps extends React.HTMLAttributes<HTMLDivElement> {
  delayMs?: number;
  children: React.ReactNode;
}

export function Reveal({ delayMs = 0, className, style, children, ...props }: RevealProps) {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = React.useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    if (prefersReducedMotion()) return true;
    return !('IntersectionObserver' in window);
  });

  React.useEffect(() => {
    if (visible) return;
    const el = ref.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '0px 0px -40px 0px', threshold: 0.08 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <div
      ref={ref}
      data-visible={visible ? 'true' : 'false'}
      style={delayMs > 0 ? { transitionDelay: `${delayMs}ms`, ...style } : style}
      className={cn('fs-reveal', className)}
      {...props}
    >
      {children}
    </div>
  );
}
