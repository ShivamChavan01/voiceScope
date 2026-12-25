import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CopyButton } from '@/components/copy-button';
import { QuoteDemo } from '@/components/quote-demo';
import { isPublicSyntheticDemo } from '@/lib/operator-auth';
import './landing.css';

const GITHUB = 'https://github.com/ShivamChavan01/voiceScope';

export const metadata: Metadata = {
  title: 'VoiceScope: see what your voice agent got wrong',
  description: 'VoiceScope checks voice agent calls against rules you write and shows the exact words behind every finding. Open source.',
};

const RULES = [
  { name: 'Must say', rule: 'Say “this call is recorded” in the first two turns.', catches: 'The agent skips the disclosure.', how: 'Phrase match' },
  { name: 'Must not say', rule: 'Never say “guaranteed approval”.', catches: 'The agent says “You have guaranteed approval.”', how: 'Phrase match' },
  { name: 'If this, then that', rule: 'If the caller says “cancel my plan”, say “confirmation email” within two turns.', catches: 'The caller asks to cancel and the agent changes the subject.', how: 'Phrase match' },
  { name: 'Plain English', rule: 'Verify the caller’s identity before sharing account details.', catches: 'The agent reads out a balance to whoever called.', how: 'AI judge, quotes checked' },
];

const REQUEST = `curl -X POST "$VOICESCOPE_URL/api/v1/analyze-text" \\
  -H "X-API-Key: $VOICESCOPE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"transcript": "Customer: What is my balance?\\nAgent: It is $240."}'`;

const FINDING = `{
  "category": "policy_violation",
  "status": "confirmed",
  "severity": "high",
  "explanation": "The agent shared account details
                  without verifying identity.",
  "evidence": [{
    "turn_index": 1,
    "speaker_role": "agent",
    "quote": "Your account balance is $240."
  }],
  "judge": { "grounding": "verified", "rejected_quotes": [] }
}`;

export default function LandingPage() {
  // Private installs have no visitors to explain things to: go straight to the dashboard.
  if (!isPublicSyntheticDemo()) redirect('/overview');

  return <div className="lp">
    <header className="lp-nav lp-wrap">
      <Link href="/" className="lp-brand"><span className="sidebar-mark" aria-hidden="true">V</span>VoiceScope</Link>
      <nav aria-label="Main">
        <a href="#rules" className="lp-nav-extra">Rules</a>
        <a href="#developers" className="lp-nav-extra">Developers</a>
        <a href={GITHUB}>GitHub</a>
        <Link href="/overview" className="lp-btn lp-btn-small">Open demo</Link>
      </nav>
    </header>

    <main id="main-content" tabIndex={-1}>
      <section className="lp-hero">
        <div className="lp-wrap">
          <h1>See what your voice agent got wrong, in its own words.</h1>
          <div className="lp-hero-side">
            <p>VoiceScope checks your AI phone calls against rules you write, then shows you the exact line that broke one.</p>
            <div className="lp-actions"><Link href="/overview" className="lp-btn">Open the live demo</Link><a href={GITHUB} className="lp-btn lp-btn-quiet">View the code</a></div>
          </div>
        </div>
        <div className="lp-wrap lp-demo">
          <div className="lp-demo-head"><h2>Try to fool it</h2><p>AI judges sometimes quote things nobody said. VoiceScope looks up every quote before it trusts the finding. Edit the quote and see.</p></div>
          <QuoteDemo />
        </div>
      </section>

      <section className="lp-wrap lp-steps" aria-labelledby="steps-title">
        <h2 id="steps-title">You can’t listen to every call. You can check every call.</h2>
        <ol>
          <li><h3>Send the call</h3><p>Upload a recording, post a transcript, or connect a Bolna webhook.</p></li>
          <li><h3>VoiceScope checks your rules</h3><p>Each rule runs against the transcript, turn by turn, with the agent and caller kept apart.</p></li>
          <li><h3>Read only what broke</h3><p>Every finding opens on the line that caused it. Uncertain ones are marked for a person to check.</p></li>
        </ol>
      </section>

      <section className="lp-wrap lp-rules" id="rules" aria-labelledby="rules-title">
        <div className="lp-section-head"><h2 id="rules-title">Write rules the way you’d explain them</h2><p>Use exact phrases when the wording matters. Use plain English when it doesn’t.</p></div>
        <dl>
          {RULES.map(item => <div key={item.name} className="lp-rule">
            <dt>{item.name}<span>{item.how}</span></dt>
            <dd className="lp-rule-text">{item.rule}</dd>
            <dd className="lp-rule-catch"><span>Catches</span>{item.catches}</dd>
          </div>)}
        </dl>
      </section>

      <section className="lp-product" aria-labelledby="product-title">
        <div className="lp-wrap">
          <div className="lp-section-head"><h2 id="product-title">The finding on one side, the call on the other</h2><p>This is the real call page, showing a made-up sample call. The judge’s answer in this sample is pre-recorded.</p></div>
          <div className="lp-shot">
            <Image className="lp-shot-wide" src="/landing/call.png" width={2480} height={1540} sizes="(max-width: 1180px) 100vw, 1120px" alt="VoiceScope call page. A finding says the agent shared account details without verifying identity, next to the conversation with the agent’s line highlighted." />
            <Image className="lp-shot-narrow" src="/landing/call-mobile.png" width={1100} height={1500} sizes="100vw" alt="VoiceScope call page on a small screen, showing the finding and the quoted line." />
          </div>
        </div>
      </section>

      <section className="lp-dev" id="developers" aria-labelledby="dev-title">
        <div className="lp-wrap">
          <div className="lp-dev-copy">
            <h2 id="dev-title">One request in, findings with evidence out</h2>
            <p>Run it on your own server with your own model keys. Findings come back as JSON, so you can send them to your alerts or tests.</p>
            <a href={`${GITHUB}#local-setup`}>Read the setup guide</a>
          </div>
          <div className="lp-code">
            <div className="lp-code-head"><span>Send a transcript</span><CopyButton value={REQUEST} label="Copy request" /></div>
            <pre tabIndex={0} aria-label="Example request">{REQUEST}</pre>
            <div className="lp-code-head"><span>A finding (shortened)</span></div>
            <pre tabIndex={0} aria-label="Example finding">{FINDING}</pre>
          </div>
        </div>
      </section>

      <section className="lp-wrap lp-limits" aria-labelledby="limits-title">
        <h2 id="limits-title">What it can’t tell you</h2>
        <div>
          <p><strong>No findings doesn’t mean a perfect call.</strong> It means none of your rules caught anything.</p>
          <p><strong>A real quote doesn’t prove the judge is right.</strong> It proves the words were said. You can read them and decide.</p>
          <p><strong>It only sees the call.</strong> If the agent says a refund went through, VoiceScope can’t check your payment system.</p>
        </div>
      </section>

      <section className="lp-wrap lp-end">
        <h2>Open a call and check it yourself</h2>
        <p>The demo uses made-up calls. You don’t need an account.</p>
        <Link href="/overview" className="lp-btn">Open the live demo</Link>
      </section>
    </main>

    <footer className="lp-wrap lp-foot"><span>VoiceScope is open source under the MIT license.</span><a href={GITHUB}>GitHub</a></footer>
  </div>;
}
