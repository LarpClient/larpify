/** Tiny animated bars shown next to the playing track. */
export function Equalizer({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex h-3.5 items-end gap-[2px] ${className}`} aria-hidden>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="w-[3px] rounded-sm bg-[var(--accent)]"
          style={{ animation: `eq 0.9s ${i * 0.18}s ease-in-out infinite alternate`, height: '40%' }}
        />
      ))}
      <style>{`@keyframes eq { 0% { height: 25% } 50% { height: 100% } 100% { height: 45% } }`}</style>
    </span>
  );
}
