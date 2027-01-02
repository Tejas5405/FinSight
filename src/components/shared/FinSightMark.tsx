import { cn } from '../../lib/utils';

export function FinSightMark({
  className,
  inverted = false,
}: {
  className?: string;
  inverted?: boolean;
}) {
  const frameFill = inverted ? '#F4F2E8' : '#0755B5';
  const glyphFill = inverted ? '#0755B5' : '#F4F2E8';
  const accentFill = inverted ? '#5E92D1' : '#8EB9EE';

  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={cn('h-7 w-7 shrink-0', className)}
    >
      <rect width="32" height="32" fill={frameFill} />
      {/* Sharp architectural bracket glyph echoing blueprint precision */}
      <path d="M9 7H13V9.5H11.5V22.5H13V25H9V7Z" fill={glyphFill} />
      <path d="M23 7H19V9.5H20.5V22.5H19V25H23V7Z" fill={glyphFill} />
      {/* Telemetry bars inside the frame */}
      <rect x="13" y="18" width="2" height="4.5" fill={accentFill} />
      <rect x="15.5" y="14" width="2" height="8.5" fill={glyphFill} />
      <rect x="18" y="10" width="2" height="12.5" fill={accentFill} />
      <rect x="13" y="23.25" width="7" height="1" fill={glyphFill} />
    </svg>
  );
}
