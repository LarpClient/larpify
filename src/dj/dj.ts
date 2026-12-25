/**
 * The DJ: fills the queue in blocks from what you listen to and says a recorded
 * line between them.
 */
import { create } from 'zustand';
import type { Track } from '@/core/types';
import * as Q from '@/lib/queue';
import { isBlocked } from '@/lib/blocklist';
import { DJ_LABEL, setTrackIntro, toEngineVolume, useClock, usePlayer } from '@/player/store';
import { currentProvider } from '@/services/provider';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { translate } from '@/i18n';
import type { DjLineKind } from './lines';
import { djPools, nextBlock, startLine, type Pools } from './pick';
import { djCue } from './voice';

export const useDj = create<{ active: boolean }>()(() => ({ active: false }));

let pools: Pools = { ulubione: [], dawno: [], nowe: [], miedzy: [] };
/** The line to say before a song, by its id. */
let intros = new Map<string, DjLineKind>();
let used = new Set<string>();
let turn = 0;
let quickSkips = 0;

const likedTracks = () => useLibrary.getState().liked.map((l) => l.track);

/** New songs for the "something new" blocks, from the radio of a favourite. */
async function findNewSongs(): Promise<void> {
  const provider = currentProvider();
  const seeds = pools.ulubione.length ? pools.ulubione : pools.miedzy;
  const seed = seeds[Math.floor(Math.random() * Math.min(seeds.length, 10))];
  if (!seed || !provider.getRadio) return;
  try {
    const known = new Set(pools.miedzy.map((t) => t.externalId));
    pools.nowe = (await provider.getRadio(seed)).filter((t) => !known.has(t.externalId) && !isBlocked(t));
  } catch { /* offline: the DJ carries on with what you already know */ }
}

function takeBlocks(count: number): Track[] {
  const out: Track[] = [];
  for (let i = 0; i < count; i++) {
    const block = nextBlock(pools, turn++, used);
    if (!block) break;
    intros.set(block.tracks[0]!.id, block.kind);
    out.push(...block.tracks);
  }
  return out;
}

/** Call straight from a tap: phones only let the voice play when it starts in one. */
export function startDj(): void {
  pools = djPools(useLibrary.getState().history, likedTracks(), Date.now(), isBlocked);
  if (pools.miedzy.length < 3) {
    useUi.getState().toast(translate(useSettings.getState().language, 'dj.needHistory'), 'info');
    return;
  }
  intros = new Map();
  used = new Set();
  turn = 0;
  quickSkips = 0;
  const tracks = takeBlocks(2);
  intros.set(tracks[0]!.id, startLine(new Date().getHours()));
  // Blocks only make sense in order. Set before the DJ counts as on: until playTracks
  // names the queue, any change to the player would switch him straight off.
  usePlayer.setState({ shuffle: false, repeat: 'off', originalQueue: null });
  useDj.setState({ active: true });
  usePlayer.getState().playTracks(tracks, 0, DJ_LABEL);
  useUi.getState().toast(translate(useSettings.getState().language, 'dj.startedToast'), 'success');
  void findNewSongs();
}

/** "Something else": drops what was coming and jumps to a block of another kind, announced. */
export function djOtherPicks(): void {
  const player = usePlayer.getState();
  if (!useDj.getState().active) return;
  const more = takeBlocks(2);
  if (!more.length) return;
  intros.set(more[0]!.id, 'po_pominieciu');
  usePlayer.setState({ queue: [...player.queue.slice(0, player.index + 1), ...more], priorityCount: 0 });
  usePlayer.getState().next(true);
  quickSkips = 0;
}

/** The queue stays; the DJ stops talking and adding to it. */
export function stopDj(): void {
  useDj.setState({ active: false });
  useUi.getState().toast(translate(useSettings.getState().language, 'dj.stoppedToast'), 'info');
  // Without his label the usual radio fills the queue again.
  usePlayer.setState({ contextLabel: undefined });
  // Cut off mid-sentence: start the song he was announcing.
  if (usePlayer.getState().cancelIntro()) usePlayer.getState().togglePlay();
}

setTrackIntro((track) => {
  const kind = intros.get(track.id);
  if (!useDj.getState().active || !kind) return null;
  intros.delete(track.id);
  const settings = useSettings.getState();
  // The recordings are Polish.
  if (!settings.djVoice || settings.language !== 'pl') return null;
  const player = usePlayer.getState();
  const cue = djCue(kind, player.muted ? 0 : toEngineVolume(player.volume) / 100);
  return {
    play: () => {
      useUi.getState().toast(`DJ: ${cue.text}`, 'info');
      return cue.play();
    },
    stop: cue.stop,
  };
});

usePlayer.subscribe((state, prev) => {
  if (!useDj.getState().active) return;
  if (state.contextLabel !== DJ_LABEL) {
    useDj.setState({ active: false });
    return;
  }
  if (state.index === prev.index) return;
  // The clock still shows the song just left.
  const skipped = state.index === prev.index + 1 && prev.status === 'playing' && useClock.getState().position < 30;
  quickSkips = skipped ? quickSkips + 1 : 0;
  const changeMood = quickSkips >= 2;
  if (!changeMood && state.queue.length - state.index > 3) return;

  // Two quick skips: drop the rest of the block and try another kind.
  const keep = changeMood ? state.queue.slice(0, state.index + 1) : state.queue;
  const more = takeBlocks(changeMood ? 2 : 1);
  if (!more.length) return;
  if (changeMood) {
    quickSkips = 0;
    const current = state.queue[state.index];
    if (current) intros.set(current.id, 'po_pominieciu');
    usePlayer.setState({ queue: [...keep, ...more], priorityCount: 0 });
  } else {
    usePlayer.setState(Q.append(usePlayer.getState(), more));
  }
  if (pools.nowe.every((t) => used.has(t.id))) void findNewSongs();
});
