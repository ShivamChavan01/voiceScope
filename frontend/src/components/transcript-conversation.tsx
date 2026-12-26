import { Bot, UserRound } from 'lucide-react';
import type { Run } from '../lib/api';
import { speakerLabel } from '../lib/evaluation';

type Props = {
  run: Run;
  highlightedTurn: number | null;
  registerTurn?: (index: number, element: HTMLDivElement | null) => void;
  quotes?: { turn_index: number; quote: string }[];
};

// Marks only exact substring occurrences; overlapping quotes merge into one mark.
export function markQuotes(text: string, quotes: string[], className = 'evidence-highlight') {
  const ranges: [number, number][] = [];
  for (const quote of quotes) {
    if (!quote) continue;
    for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + quote.length)) ranges.push([at, at + quote.length]);
  }
  const parts = [];
  let done = 0;
  for (const [start, end] of ranges.sort((a, b) => a[0] - b[0])) {
    if (end <= done) continue;
    const from = Math.max(start, done);
    parts.push(text.slice(done, from), <mark className={className} key={from}>{text.slice(from, end)}</mark>);
    done = end;
  }
  parts.push(text.slice(done));
  return parts;
}

export function TranscriptConversation({ run, highlightedTurn, registerTurn, quotes = [] }: Props) {
  const turns = run.transcript_speakers;
  if (!turns?.length) {
    const text = run.evaluation?.raw_transcript || run.transcript_preview;
    return text ? <div className="review-stack"><p className="conversation-fallback-note">Speaker labels unavailable</p><div className="review-raw-transcript">{text}</div></div> : <section className="review-empty"><h3>Transcript unavailable</h3><p>No transcript was persisted for this run.</p></section>;
  }
  return <div className="conversation" role="list" aria-label="Call conversation">
    {turns.map((turn, index) => {
      const side = turn.role === 'agent' ? 'agent' : turn.role === 'customer' ? 'caller' : 'unknown';
      const Icon = side === 'agent' ? Bot : UserRound;
      const label = speakerLabel(turn).replace(/^Customer/, 'Caller');
      return <div role="listitem" className={`conversation-message conversation-message-${side}`} key={index}>
        <div className="conversation-avatar" aria-hidden="true"><Icon size={16} /></div>
        <div className="conversation-content">
          <span className="conversation-speaker">{label}</span>
          <div ref={element => registerTurn?.(index, element)} data-turn-index={index} className={`conversation-bubble${highlightedTurn === index ? ' turn-highlighted' : ''}`}>
            {highlightedTurn === index && <span className="conversation-evidence">Linked evidence</span>}
            <p>{markQuotes(turn.text, quotes.filter(item => item.turn_index === index).map(item => item.quote))}</p>
          </div>
        </div>
      </div>;
    })}
  </div>;
}
