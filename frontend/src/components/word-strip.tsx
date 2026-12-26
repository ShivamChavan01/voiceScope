'use client';

import { useEffect, useRef, type CSSProperties } from 'react';
import type { Run } from '../lib/api';
import type { ReliabilityReport } from '../lib/reliability';
import { ruleName } from '../lib/call-navigation';
import { speakerLabel } from '../lib/evaluation';
import { wordStrip, type StripWord } from '../lib/word-strip';

const bars = (words: StripWord[], agent: boolean) => words.map(word => `M${word.at} 50V${agent ? 50 - word.size * 42 : 50 + word.size * 42}`).join('');

/** The whole call at a glance: agent above the line, caller below, one bar per word. */
export function WordStrip({ run, report, turn, onTurn }: { run: Run; report: ReliabilityReport | null; turn?: number | null; onTurn: (index: number) => void }) {
  const said = run.transcript_speakers ?? [];
  const strip = wordStrip(said, report?.findings ?? [], finding => ruleName(report?.policy_snapshots.find(item => item.id === finding.policy_id)?.title || finding.title));
  // A long call is wider than the page, so bring the line that matters into view.
  const lead = turn ?? strip.flags[0]?.turn;
  const at = strip.turns.find(item => item.index === lead);
  const middle = at && strip.total ? (at.start + at.end) / 2 / strip.total : 0;
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = scroller.current;
    if (element) element.scrollLeft = middle * element.scrollWidth - element.clientWidth / 2;
  }, [middle, run.run_id]);
  if (!strip.total) return null;
  const place = (start: number, end: number) => ({ left: `${start / strip.total * 100}%`, width: `${(end - start) / strip.total * 100}%` });

  return <div className="strip" ref={scroller} style={{ '--words': strip.total } as CSSProperties}>
    <div className="wrap"><div className="strip-lanes" key={run.run_id}>
      {strip.flags.map((flag, i) => <div key={flag.id} className={`strip-flag strip-${flag.tone}`} style={place(flag.start, flag.end)}>
        {/* A label may run on until the next one starts. */}
        <span style={{ maxWidth: `${((strip.flags[i + 1]?.start ?? strip.total) - flag.start) / (flag.end - flag.start) * 100}%` }}>{flag.title}</span>
      </div>)}
      <svg viewBox={`0 0 ${strip.total} 100`} preserveAspectRatio="none" aria-hidden="true">
        {strip.turns.map(item => <g key={item.index} className={item.agent ? 'strip-agent' : 'strip-caller'} data-current={item.index === turn || undefined}>
          {([null, 'review', 'confirmed'] as const).map(tone => <path key={tone} className={tone ? `strip-${tone}` : undefined} d={bars(item.words.filter(word => word.tone === tone), item.agent)} />)}
        </g>)}
      </svg>
      {strip.turns.map(item => <button key={item.index} type="button" className="strip-turn" style={place(item.start, item.end)} aria-pressed={item.index === turn} title={said[item.index].text}
        aria-label={`${speakerLabel(said[item.index]).replace(/^Customer/, 'Caller')}: ${said[item.index].text}`} onClick={() => onTurn(item.index)} />)}
    </div></div>
  </div>;
}
