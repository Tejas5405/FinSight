import { cn } from '../../lib/utils';

export function FinSightMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={cn('h-7 w-7 shrink-0', className)}
    >
      <rect width="32" height="32" rx="7" fill="#111C2E" className="dark:fill-[#18263A]" />
      <rect
        x="0.5"
        y="0.5"
        width="31"
        height="31"
        rx="6.5"
        stroke="#293B51"
        strokeOpacity="0.85"
      />
      {/* Precision baseline grid */}
      <path d="M7.5 22.5H24.5" stroke="#4E6075" strokeWidth="1.25" strokeLinecap="round" />
      {/* Financial telemetry bars */}
      <rect x="8.5" y="16" width="3" height="6.5" rx="0.75" fill="#6B9FF0" />
      <rect x="13.5" y="12.5" width="3" height="10" rx="0.75" fill="#16A99A" />
      <rect x="18.5" y="9" width="3" height="13.5" rx="0.75" fill="#A7E8D5" />
      {/* Precision sightline signal */}
      <path
        d="M8 14L14.5 10L20.5 11.5L24.5 7.5"
        stroke="#3CCBC0"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="24.5" cy="7.5" r="1.75" fill="#A7E8D5" />
    </svg>
  );
}
