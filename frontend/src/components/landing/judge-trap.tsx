'use client';

import { useState } from 'react';
import { CALL, STATUS_LABEL, type FindingStatus } from '@/lib/landing-call';
import { checkQuote, matchedRange, type QuoteResult } from '@/lib/quote-check';
import './judge-trap.css';

const TRIES: { name: string; quote: string; turn: number }[] = [
  { name: 'The real quote', quote: 'you’ll have your refund today', turn: 2 },
  { name: 'One word off', quote: 'you’ll get your refund today', turn: 2 },
  { name: 'Completely made up', quote: 'Your refund was sent this morning', turn: 2 },
  { name: 'The caller’s words', quote: 'That’s what the last one said', turn: 3 },
];

const VERDICTS: Record<QuoteResult, { status: FindingStatus | null; text: (turn: number) => string }> = {
  confirmed: { status: 'confirmed', text: turn => `The agent said exactly this in turn ${turn}. The finding stands.` },
  not_found: { status: 'needs_review', text: turn => `Nobody says this in turn ${turn}. The finding doesn’t count until a person looks.` },
  caller_only: { status: 'needs_review', text: () => 'The caller said this, not the agent. It can’t show what the agent did.' },
  too_short: { status: null, text: () => 'There’s no quote to look up.' },
};

export function JudgeTrap() {
  const [quote, setQuote] = useState(TRIES[0].quote);
  const [turn, setTurn] = useState(TRIES[0].turn);
  const result = checkQuote(CALL.turns[turn], quote);
  const verdict = VERDICTS[result];

  return <section className="lp-section jt" id="judge" aria-labelledby="judge-title">
    <div className="lp-wrap">
      <div className="lp-head">
        <h2 id="judge-title">Some rules need a judge. So we check the judge.</h2>
        <p className="lp-lead">“Don’t make promises about refunds” isn’t a phrase you can search for. An AI judge can read the call for it. But AI judges sometimes quote things nobody said, so VoiceScope looks up every quote before it trusts the finding.</p>
      </div>

      <div className="jt-dare">
        <h3>Try to fool it</h3>
        <div className="jt-tries" role="group" aria-label="Quotes to try">
          {TRIES.map(item => <button type="button" className="lp-try" key={item.name} aria-pressed={quote === item.quote && turn === item.turn}
            onClick={() => { setQuote(item.quote); setTurn(item.turn); }}>{item.name}</button>)}
        </div>
      </div>

      <div className="lp-panel jt-panel">
        <div className="jt-part">
          <p className="jt-says">
            <label htmlFor="jt-turn">The judge says the agent broke the rule, and quotes</label>{' '}
            <select id="jt-turn" value={turn} onChange={event => setTurn(Number(event.target.value))}>
              {CALL.turns.map((_, index) => <option key={index} value={index}>turn {index + 1}</option>)}
            </select>
          </p>
          <div className="jt-quote" data-long={quote.length > 44}>
            {/* A copy of the text underneath places the closing mark right after the last word. */}
            <div aria-hidden="true"><i>“</i><span>{quote}</span><i>”</i></div>
            <textarea aria-label="The judge’s quote. Type your own." value={quote} maxLength={120} rows={1} spellCheck={false}
              onChange={event => setQuote(event.target.value.replace(/\n/g, ' '))}
              onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} />
          </div>
          <p className="jt-hint">Edit the quote. Change one word, or make one up.</p>
        </div>

        <div className="jt-part jt-real">
          <p className="jt-says">What was actually said in turn {turn + 1}</p>
          <div className="jt-stack">
            {CALL.turns.map((item, index) => {
              const range = index === turn && result !== 'too_short' ? matchedRange(item.text, quote) : null;
              return <p className="jt-turn" key={index} data-hidden={index !== turn} aria-hidden={index !== turn}>
                <span>{item.speaker === 'agent' ? 'Agent' : 'Caller'}:</span>{' '}
                {range ? <>{item.text.slice(0, range[0])}<mark className="lp-mark" data-status={verdict.status}>{item.text.slice(...range)}</mark>{item.text.slice(range[1])}</> : item.text}
              </p>;
            })}
          </div>
        </div>

        <div className="jt-part jt-verdict jt-stack" data-status={verdict.status ?? 'none'}>
          {Object.entries(VERDICTS).map(([key, item]) => <div key={key} data-hidden="true" aria-hidden="true">
            {item.status && <span className="lp-chip">{STATUS_LABEL[item.status]}</span>}
            <p>{item.text(6)}</p>
          </div>)}
          <div role="status">
            {verdict.status && <span className="lp-chip" data-status={verdict.status} key={result}>{STATUS_LABEL[verdict.status]}</span>}
            <p>{verdict.text(turn + 1)}</p>
          </div>
        </div>
      </div>
      <p className="jt-note">Our tests replay 35 saved judge answers through this check. It handles all 35 correctly and catches all 5 made-up quotes. That tests our check, not how smart the AI model is.</p>
    </div>
  </section>;
}
