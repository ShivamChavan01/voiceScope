'use client';

import { useState, type ReactNode } from 'react';
import { CALL, STATUS_LABEL } from '@/lib/landing-call';
import type { PhraseRule } from '@/lib/rule-check';
import { runRule, type Mark } from './rule-lab-result';
import './rule-lab.css';

type Kind = PhraseRule['kind'];
type Blanks = { never: string; must: string; mustTurns: number; trigger: string; reply: string; replyTurns: number };

const KINDS: [Kind, string][] = [['must_not_say', 'Never say'], ['must_say', 'Must say'], ['if_then', 'If, then']];
const TRIES: Record<Kind, [string, Partial<Blanks>][]> = {
  must_not_say: ['guarantee', 'sorry', 'free of charge'].map(word => [word, { never: word }]),
  must_say: ['call is recorded', 'how can I help'].map(words => [words, { must: words }]),
  if_then: [['real person', 'connect you'], ['my money', 'sorry'], ['cancel', 'confirmation email']]
    .map(([trigger, reply]) => [`${trigger} then ${reply}`, { trigger, reply }]),
};
// The longest answer the result can give, used to hold its space.
const LONGEST = 'The caller says it in turns 2, 4 and 6, and the agent’s next 3 turns don’t answer with your words. A person should check.';

function Blank({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <input className="rl-blank" type="text" aria-label={label} value={value} maxLength={60}
    size={Math.max(value.length, 4)} autoComplete="off" autoCapitalize="off" spellCheck={false}
    onChange={event => onChange(event.target.value)} />;
}

function Turns({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return <select className="rl-blank rl-turns" aria-label="Number of agent turns" value={value} onChange={event => onChange(Number(event.target.value))}>
    {[1, 2, 3].map(count => <option key={count} value={count}>{count} {count === 1 ? 'turn' : 'turns'}</option>)}
  </select>;
}

function marked(text: string, marks: Mark[]): ReactNode[] {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const mark of [...marks].sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (mark.to <= at) continue;
    const from = Math.max(at, mark.from);
    if (from > at) parts.push(text.slice(at, from));
    parts.push(<mark className="lp-mark" data-status={mark.status} key={from}>{text.slice(from, mark.to)}</mark>);
    at = mark.to;
  }
  parts.push(text.slice(at));
  return parts;
}

export function RuleLab() {
  const [kind, setKind] = useState<Kind>('must_not_say');
  const [blanks, setBlanks] = useState<Blanks>({ never: 'guarantee', must: 'call is recorded', mustTurns: 1, trigger: 'real person', reply: 'connect you', replyTurns: 1 });
  const fill = (next: Partial<Blanks>) => setBlanks(current => ({ ...current, ...next }));

  const rule: PhraseRule = kind === 'must_not_say' ? { kind, phrases: [blanks.never] }
    : kind === 'must_say' ? { kind, phrases: [blanks.must], withinAgentTurns: blanks.mustTurns }
      : { kind, triggerPhrases: [blanks.trigger], requiredPhrases: [blanks.reply], withinAgentTurns: blanks.replyTurns };
  const { status, message, marks, checked, triggers } = runRule(rule);

  const sentence: Record<Kind, ReactNode> = {
    must_not_say: <>The agent must never say <Blank label="Words the agent must never say" value={blanks.never} onChange={never => fill({ never })} /></>,
    must_say: <>The agent must say <Blank label="Words the agent must say" value={blanks.must} onChange={must => fill({ must })} /> in
      its first <Turns value={blanks.mustTurns} onChange={mustTurns => fill({ mustTurns })} /></>,
    if_then: <>When the caller says <span className="rl-keep"><Blank label="Words the caller says" value={blanks.trigger} onChange={trigger => fill({ trigger })} />,</span> the
      agent must say <Blank label="Words the agent must answer with" value={blanks.reply} onChange={reply => fill({ reply })} /> in
      its next <Turns value={blanks.replyTurns} onChange={replyTurns => fill({ replyTurns })} /></>,
  };

  return <section className="lp-section rl" id="rules" aria-labelledby="rules-title">
    <div className="lp-wrap">
      <div className="lp-head">
        <h2 id="rules-title">Write a rule. Run it on that call.</h2>
        <p className="lp-lead">Change a word and the whole call is checked again, right in your browser, with the same rules the app uses.</p>
      </div>

      <div className="lp-panel rl-panel">
        <div className="rl-rule">
          <div className="lp-seg" role="group" aria-label="Kind of rule">
            {KINDS.map(([id, name]) => <button type="button" key={id} aria-pressed={kind === id} onClick={() => setKind(id)}>{name}</button>)}
          </div>

          <div className="rl-stack">
            {KINDS.map(([id]) => <div key={id} data-hidden={kind !== id} aria-hidden={kind !== id}>
              <p className="rl-sentence">{sentence[id]}</p>
              <p className="rl-hint">Type over the underlined words, or try one of these.</p>
              <div className="rl-tries" role="group" aria-label="Try">
                <span aria-hidden="true">Try</span>
                {TRIES[id].map(([name, next]) => <button type="button" className="lp-try" key={name}
                  aria-pressed={Object.entries(next).every(([key, value]) => blanks[key as keyof Blanks] === value)}
                  onClick={() => fill(next)}>{name}</button>)}
              </div>
            </div>)}
            {/* The tallest thing a Try button can make, so filling it in moves nothing on a narrow screen. */}
            <div data-hidden="true" aria-hidden="true">
              <p className="rl-sentence">When the caller says <span className="rl-keep"><span className="rl-blank">cancel</span>,</span> the agent must say <span className="rl-blank">confirmation email</span> in
                its next <span className="rl-blank rl-turns">1 turn</span></p>
              <p className="rl-hint">Type over the underlined words, or try one of these.</p>
              <div className="rl-tries"><span>Try</span>{TRIES.if_then.map(([name]) => <span className="lp-try" key={name}>{name}</span>)}</div>
            </div>
          </div>

          <div className="rl-stack rl-result">
            <div data-hidden="true" aria-hidden="true"><span className="lp-chip">{STATUS_LABEL.clear}</span><p>{LONGEST}</p></div>
            <div role="status">
              {status && <span className="lp-chip" data-status={status}>{STATUS_LABEL[status]}</span>}
              <p data-empty={!status}>{message}</p>
            </div>
          </div>
        </div>

        <ol className="lp-turns rl-call" aria-label="The call">
          {CALL.turns.map((turn, index) => {
            const looked = checked.includes(index);
            const quiet = status !== null && !looked && !marks[index].length && !triggers.includes(index);
            return <li className="lp-turn" data-speaker={turn.speaker} data-quiet={quiet} key={index}>
              <span>{turn.speaker === 'agent' ? 'Agent' : 'Caller'}, turn {index + 1}{looked && <em> · checked</em>}</span>
              <p>{marked(turn.text, marks[index])}</p>
            </li>;
          })}
        </ol>
      </div>
      <p className="rl-note">Phrase rules match exact words, not meaning. For meaning, you need a judge.</p>
    </div>
  </section>;
}
