import { useState } from 'react';
import { Music2, User, ListMusic } from 'lucide-react';
import { artworkUrl, cn } from '@/lib/utils';

export function Artwork({
  src, alt = '', size = 544, className, rounded = 'rounded-lg', kind = 'track', eager,
}: { src?: string; alt?: string; size?: number; className?: string; rounded?: string; kind?: 'track' | 'artist' | 'playlist'; eager?: boolean }) {
  const [failed, setFailed] = useState(false);
  const url = artworkUrl(src, size);
  const Icon = kind === 'artist' ? User : kind === 'playlist' ? ListMusic : Music2;
  return (
    <div className={cn('relative overflow-hidden bg-[var(--surface-2)] shrink-0', rounded, className)}>
      {url && !failed ? (
        <img
          src={url}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
          draggable={false}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-[var(--fg-subtle)]">
          <Icon className="h-1/3 w-1/3" strokeWidth={1.5} />
        </div>
      )}
    </div>
  );
}
