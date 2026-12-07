/** Tiny animated bars shown next to the playing track (GPU transform, zero layout reflow). */
export function Equalizer({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex h-3.5 items-end gap-[2px] ${className}`} aria-hidden>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="eq-bar h-full w-[3px] rounded-sm bg-[var(--accent)]"
          style={{ animationDelay: `${i * 0.18}s` }}
        />
      ))}
    </span>
  );
}
