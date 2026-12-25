import { cn } from '@/lib/utils';

/** The DJ: a robot in headphones. Grey while he is off, in colour and bobbing while he is on. */
export function DjIcon({ className, active }: { className?: string; active?: boolean }) {
  return (
    <svg viewBox="0 0 48 48" className={cn(!active && 'opacity-70 grayscale', active && 'animate-[dj-bob_1.2s_ease-in-out_infinite]', className)} aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="#2563eb" />
      <path d="M11 27v-4a13 13 0 0 1 26 0v4" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <rect x="14" y="20" width="20" height="17" rx="7" fill="#fff" />
      <circle cx="20" cy="27" r="2.6" fill="#14161c" />
      <circle cx="28" cy="27" r="2.6" fill="#14161c" />
      <path d="M20 32q4 3 8 0" fill="none" stroke="#14161c" strokeWidth="2" strokeLinecap="round" />
      <rect x="8" y="24" width="6" height="10" rx="3" fill="#7dd3fc" />
      <rect x="34" y="24" width="6" height="10" rx="3" fill="#7dd3fc" />
    </svg>
  );
}
