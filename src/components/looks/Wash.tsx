import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

/** A cover shrunk to a few pixels and stretched: a soft wash of its colours with no costly blur. */
export function Wash({ url, className }: { url: string | undefined; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 16, 16);
    if (!url) return;
    const image = new Image();
    image.referrerPolicy = 'no-referrer';
    image.onload = () => ctx.drawImage(image, 0, 0, 16, 16);
    image.src = url;
    return () => { image.onload = null; };
  }, [url]);
  return <canvas ref={ref} width={16} height={16} aria-hidden="true" className={cn('absolute inset-0 h-full w-full', className)} />;
}
