import { useEffect, useRef, useState } from 'react';
import { Heart } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Heart icon that gives a soft "pop" with a little ring when a track gets liked. */
export function LikeHeart({ liked, className }: { liked: boolean; className?: string }) {
  const prev = useRef(liked);
  const [burst, setBurst] = useState(0);
  useEffect(() => {
    if (liked && !prev.current) setBurst((n) => n + 1);
    prev.current = liked;
  }, [liked]);
  return (
    <span className="relative inline-flex">
      <Heart key={burst} className={cn(className, burst > 0 && 'heart-pop')} fill={liked ? 'currentColor' : 'none'} />
      {burst > 0 && <span key={`b${burst}`} className="heart-burst" aria-hidden />}
    </span>
  );
}
