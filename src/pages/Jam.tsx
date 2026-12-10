import { JamPanel } from '@/components/JamPanel';

/** Jam and Blend as a full page; on wide screens they also live in the right panel. */
export default function Jam() {
  return (
    <div className="mx-auto max-w-xl pb-10 pt-2">
      <JamPanel />
    </div>
  );
}
