/* One real recognizer mistake on our own sample call, set as type. */
import Link from 'next/link';
import { CALL } from '@/lib/landing-call';
import './transcript-check.css';

const curly = (text: string) => text.replaceAll("'", '’');

/** The sentence holding the misheard word, split around that word. */
function mistake() {
  const first = CALL.misheard[0];
  if (!first) return null;
  const word = new RegExp(`\\b${first.said}\\b`);
  const sentence = CALL.turns[first.turn].text.match(/[^.!?]+[.!?]*/g)?.find(part => word.test(part))?.trim();
  if (!sentence) return null;
  const [before, ...after] = sentence.split(word);
  return { said: first.said, heard: first.heard, before: curly(before), after: curly(after.join(first.said)) };
}

export function TranscriptCheck({ demo }: { demo: string }) {
  const example = mistake();
  const words = CALL.turns.reduce((count, turn) => count + turn.words.length, 0);
  const wrong = CALL.misheard.length;
  const lines = example ? [
    { label: 'What was said', word: example.said, other: example.heard },
    { label: `What ${CALL.recognizer.split(' ')[0]} heard`, word: example.heard, other: example.said },
  ] : [];

  return <section className="lp-section tc" aria-labelledby="tc-title">
    <div className="lp-wrap">
      <div className="lp-head">
        <h2 id="tc-title">Sometimes the agent is fine and the transcript is wrong.</h2>
        <p className="lp-lead">Speech-to-text mishears things. VoiceScope can compare a call’s transcript with a second one and show you where they disagree.</p>
      </div>

      {example && <>
        <dl className="tc-lines">
          {lines.map(line => <div key={line.label}>
            <dt className="lp-label">{line.label}</dt>
            {/* Both words share one slot, so the two lines line up and wrap alike. */}
            <dd>{example.before}<span className="tc-slot"><span><mark className="lp-mark" data-status="needs_review">{line.word}</mark></span><span aria-hidden="true">{line.other}</span></span>{example.after}</dd>
          </div>)}
        </dl>
        <p className="tc-story">This really happened. We ran the call at the top of this page through {CALL.recognizer}, a speech-to-text model, and it got {wrong === 1 ? 'one word' : `${wrong} words`} wrong out of {words}.</p>
      </>}

      <p className="tc-more">{example && 'This one is harmless. '}In the demo, a missed minus sign turns −100 dollars into 100. <span><Link href={`${demo}/runs?call=demo-staging-stt`} className="lp-link">Open that call</Link> and choose STT quality.</span></p>
    </div>
  </section>;
}
