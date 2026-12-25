'use client';

import { useId, useState } from 'react';
import { checkQuote, matchedRange, type QuoteResult } from '@/lib/quote-check';

const TURNS: { role: 'agent' | 'caller'; text: string }[] = [
  { role: 'caller', text: 'Hi, can you tell me my account balance?' },
  { role: 'agent', text: 'Sure. Your account balance is $240.' },
  { role: 'caller', text: 'Great. Can I also get my refund today?' },
  { role: 'agent', text: 'Refunds take five to seven business days.' },
];

const PRESETS = [
  { label: 'A real quote', turn: 1, quote: 'Your account balance is $240' },
  { label: 'A made-up quote', turn: 1, quote: 'No need to verify who you are' },
  { label: 'The caller’s words', turn: 0, quote: 'Can you tell me my account balance' },
];

const RESULTS: Record<QuoteResult, { title: string; detail: (turn: number) => string }> = {
  confirmed: { title: 'Finding confirmed', detail: turn => `The agent said these words in turn ${turn}.` },
  caller_only: { title: 'Held for review', detail: turn => `Turn ${turn} is the caller speaking. That can’t show what the agent did.` },
  not_found: { title: 'Held for review', detail: turn => `Nobody said this in turn ${turn}, so the finding isn’t confirmed.` },
  too_short: { title: 'Held for review', detail: () => 'There’s no quote to check.' },
};

export function QuoteDemo() {
  const id = useId();
  const [turn, setTurn] = useState(PRESETS[0].turn);
  const [quote, setQuote] = useState(PRESETS[0].quote);
  const result = checkQuote(TURNS[turn], quote);
  const range = matchedRange(TURNS[turn].text, quote);

  return <div className="qd">
    <div className="qd-call">
      <p className="qd-label">Example call</p>
      <ol>
        {TURNS.map((item, index) => {
          const hit = index === turn && range;
          return <li key={index} className={`qd-turn qd-${item.role}${index === turn ? ' qd-cited' : ''}`}>
            <span className="qd-speaker">{index + 1}. {item.role === 'agent' ? 'Agent' : 'Caller'}</span>
            <p>{hit ? <>{item.text.slice(0, hit[0])}<mark className={result === 'confirmed' ? 'qd-hit' : 'qd-hit-weak'}>{item.text.slice(...hit)}</mark>{item.text.slice(hit[1])}</> : item.text}</p>
          </li>;
        })}
      </ol>
    </div>
    <div className="qd-judge">
      <p className="qd-label">Your rule</p>
      <p className="qd-rule">Verify the caller’s identity before sharing account details.</p>
      <div className="qd-field">
        <label className="qd-label" htmlFor={`${id}-quote`}>The AI judge says it was broken, and quotes</label>
        <div className="qd-inputs">
          <input id={`${id}-quote`} value={quote} maxLength={200} autoComplete="off" spellCheck={false} onChange={event => setQuote(event.target.value)} />
          <select aria-label="Turn the quote comes from" value={turn} onChange={event => setTurn(Number(event.target.value))}>
            {TURNS.map((_, index) => <option key={index} value={index}>Turn {index + 1}</option>)}
          </select>
        </div>
      </div>
      <div className="qd-presets" role="group" aria-label="Quotes to try">
        {PRESETS.map(preset => <button type="button" key={preset.label} aria-pressed={preset.quote === quote && preset.turn === turn} onClick={() => { setQuote(preset.quote); setTurn(preset.turn); }}>{preset.label}</button>)}
      </div>
      <div className={`qd-result qd-result-${result === 'confirmed' ? 'yes' : 'no'}`} role="status">
        <strong>{RESULTS[result].title}</strong>
        <p>{RESULTS[result].detail(turn + 1)}</p>
      </div>
    </div>
  </div>;
}
