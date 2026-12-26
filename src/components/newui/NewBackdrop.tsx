/** Behind the whole new interface: the colours of whatever is playing. */
import { useDominantColor } from '@/lib/hooks';
import { artworkUrl } from '@/lib/utils';
import { usePlayer } from '@/player/store';
import { Wash } from '../looks/Wash';
import './newui.css';

export function NewBackdrop() {
  const art = usePlayer((s) => s.queue[s.index]?.artwork);
  const color = useDominantColor(art);
  return (
    <div className="nui-backdrop" aria-hidden="true">
      <Wash url={artworkUrl(art, 120)} className="scale-125 opacity-60" />
      <div className="absolute inset-0 transition-[background] duration-1000" style={{ background: `radial-gradient(90% 65% at 28% -12%, ${color}cc, transparent 68%), radial-gradient(60% 50% at 96% 4%, ${color}77, transparent 70%)` }} />
      <div className="nui-shade absolute inset-0" />
    </div>
  );
}
