import { memo } from 'react';
import { CALL, MOMENTS, type Speaker } from '@/lib/landing-call';

const PITCH = 7; // a 4px bar and a 3px gap
const SPEAKERS: Speaker[] = ['agent', 'caller'];
// The two channels are recorded at different levels, so each lane is scaled to its own loudest moment.
const LOUDEST = { agent: Math.max(...CALL.peaks.agent), caller: Math.max(...CALL.peaks.caller) };
const share = (seconds: number) => `${(seconds / CALL.duration) * 100}%`;

/** One SVG path per lane, plus the bars that fall inside each moment. */
function bars(width: number, height: number) {
  const middle = height / 2;
  const all = { agent: '', caller: '' };
  const evidence = MOMENTS.map(() => ({ agent: '', caller: '' }));
  for (const speaker of SPEAKERS) {
    const peaks = CALL.peaks[speaker];
    const up = speaker === 'agent' ? -1 : 1;
    for (let x = 2; x < width - 1; x += PITCH) {
      const from = Math.floor(((x - 2) / width) * peaks.length);
      const to = Math.max(from + 1, Math.floor(((x - 2 + PITCH) / width) * peaks.length));
      let value = 0;
      for (let i = from; i < to && i < peaks.length; i++) value = Math.max(value, peaks[i]);
      if (value < 0.012) continue;
      // Rounded so that the server and every browser write the same path.
      const length = Math.round(Math.pow(value / LOUDEST[speaker], 0.7) * (middle - 5) * 10) / 10;
      // Round caps add 2px at each end.
      const bar = `M${x} ${middle + up * 5}v${up * Math.max(0.01, length - 4)}`;
      all[speaker] += bar;
      // A bar that touches the edge of a block belongs to it.
      const at = (x / width) * CALL.duration;
      const reach = (3 / width) * CALL.duration;
      MOMENTS.forEach((moment, i) => { if (at >= moment.start - reach && at <= moment.end + reach) evidence[i][speaker] += bar; });
    }
  }
  return { all, evidence };
}

function Lanes({ width, height, paths, className, status }: { width: number; height: number; paths: Record<Speaker, string>; className: string; status?: string }) {
  return <svg className={className} data-status={status} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
    {SPEAKERS.map(speaker => <path key={speaker} data-speaker={speaker} d={paths[speaker]} />)}
  </svg>;
}

/** The recording itself. Redraws only when the size or the revealed moments change. */
export const Wave = memo(function Wave({ width, height, shown }: { width: number; height: number; shown: string }) {
  const { all, evidence } = bars(width, height);
  return <div className="cp-wave">
    <div className="cp-middle" />
    <Lanes width={width} height={height} paths={all} className="cp-lanes cp-quiet-bars" />
    <Lanes width={width} height={height} paths={all} className="cp-lanes cp-played-bars" />
    {MOMENTS.map((moment, i) => <div key={moment.id} className="cp-evidence" data-on={shown[i] === '1' || undefined}
      style={{ clipPath: `inset(0 calc(100% - ${share(moment.end)} - 6px) 0 calc(${share(moment.start)} - 6px))` }}>
      <Lanes width={width} height={height} paths={evidence[i]} className="cp-lanes cp-evidence-bars" status={moment.status} />
    </div>)}
  </div>;
});
