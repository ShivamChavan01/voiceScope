import type { Run } from './api';
import type { ReliabilityFinding } from './reliability';

type Turn = NonNullable<Run['transcript_speakers']>[number];
export type Tone = 'confirmed' | 'review';
export type StripWord = { at: number; size: number; tone: Tone | null };
export type StripTurn = { index: number; agent: boolean; start: number; end: number; words: StripWord[] };
export type StripFlag = { id: string; title: string; tone: Tone; turn: number; start: number; end: number };

const TURN_GAP = 1.5;

/** Lays a call out as one bar per word, in the order it was said. Positions are counted in words. */
export function wordStrip(turns: Turn[], findings: ReliabilityFinding[], titleOf: (finding: ReliabilityFinding) => string) {
  const laid: StripTurn[] = [];
  const flags: StripFlag[] = [];
  let cursor = 0;
  turns.forEach((turn, index) => {
    const words = [...turn.text.matchAll(/\S+/g)].map((match, i) => ({
      from: match.index, to: match.index + match[0].length, at: cursor + i + 0.5,
      size: 0.25 + 0.75 * Math.min(match[0].length, 10) / 10, tone: null as Tone | null,
    }));
    if (!words.length) return;
    const end = cursor + words.length;
    for (const finding of findings) {
      const tone: Tone = finding.status === 'confirmed' ? 'confirmed' : 'review';
      for (const { turn_index, quote } of finding.evidence) {
        const from = turn_index === index && quote ? turn.text.indexOf(quote) : -1;
        if (from < 0) continue;
        const quoted = words.filter(word => word.to > from && word.from < from + quote.length);
        for (const word of quoted) if (word.tone !== 'confirmed') word.tone = tone;
        if (quoted.length) flags.push({ id: `${finding.id}-${index}-${from}`, title: titleOf(finding), tone, turn: index, start: quoted[0].at - 0.5, end: quoted[quoted.length - 1].at + 0.5 });
      }
    }
    laid.push({ index, agent: turn.role === 'agent', start: cursor, end, words: words.map(({ at, size, tone }) => ({ at, size, tone })) });
    cursor = end + TURN_GAP;
  });
  return { turns: laid, flags: flags.sort((a, b) => a.start - b.start), total: Math.max(0, cursor - TURN_GAP) };
}
