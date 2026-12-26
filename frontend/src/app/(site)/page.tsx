import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CallPlayer } from '@/components/landing/call-player';
import { Developers } from '@/components/landing/developers';
import { JudgeTrap } from '@/components/landing/judge-trap';
import { ProductTour } from '@/components/landing/product-tour';
import { RuleLab } from '@/components/landing/rule-lab';
import { TranscriptCheck } from '@/components/landing/transcript-check';
import { ThemeToggle } from '@/components/landing/theme-toggle';
import { CALL_URL } from '@/lib/landing-call';
import { isPublicSyntheticDemo, publicLandingDemoUrl } from '@/lib/operator-auth';
import './landing.css';
import './landing-light.css';

const GITHUB = 'https://github.com/ShivamChavan01/voiceScope';

export const metadata: Metadata = {
  title: 'VoiceScope: see what your voice agent got wrong',
  description: 'VoiceScope checks AI phone calls against rules you write, then shows the exact line that broke one. Open source.',
};

const QUESTIONS = [
  ['Does it listen while the call is happening?', 'No. It checks calls after they end. On this page the findings appear as you listen, so you can see where each one comes from.'],
  ['If it finds nothing, was the call perfect?', 'No. It means your rules and the few built-in checks caught nothing. A rule you didn’t write can’t be checked.'],
  ['If the quote is real, is the AI judge right?', 'Not always. A real quote proves the words were said. You still read them and decide if they break your rule.'],
  ['Can it tell if the refund was really sent?', 'No. It only sees the call. If the agent says the money is on its way, VoiceScope can’t check your payment system.'],
  ['Which languages work?', 'Phrase rules work in languages that put spaces between words, including Hindi. Chinese, Japanese and Thai won’t match reliably. For the AI judge, it depends on the model you connect.'],
  ['Where does my call data go?', 'Calls and findings stay in your own database. Transcripts go to the AI model you connect, and recordings go to the speech-to-text service you pick.'],
  ['What does it cost?', 'VoiceScope is free and open source. You pay for the AI model and speech-to-text you connect to it.'],
  ['Can my whole company use one install?', 'One team can. There are no separate accounts or permission levels yet, so everyone who signs in sees every call.'],
];

export default function LandingPage() {
  // Private installs have no visitors to explain things to: go straight to the
  // dashboard, unless the install publishes this page with a separate demo.
  const demo = isPublicSyntheticDemo() ? '' : publicLandingDemoUrl();
  if (demo === null) redirect('/overview');

  return <div className="lp">
    <header className="lp-nav"><div className="lp-wrap">
      <Link href="/" className="lp-brand"><span className="brand-mark" aria-hidden="true" />VoiceScope</Link>
      <nav aria-label="Main">
        <a href="#rules" className="lp-nav-extra">Try a rule</a>
        <a href="#app" className="lp-nav-extra">The app</a>
        <a href="#developers" className="lp-nav-extra">Developers</a>
        <a href={GITHUB}>GitHub</a>
        <ThemeToggle />
        <Link href={`${demo}/overview`} className="lp-btn lp-btn-small">Open demo</Link>
      </nav>
    </div></header>

    <main id="main-content" tabIndex={-1}>
      <section className="lp-hero">
        <div className="lp-wrap">
          <h1>See what your voice agent got wrong, <mark className="lp-mark">in its own words.</mark></h1>
          <div className="lp-hero-row">
            <p className="lp-lead">VoiceScope checks AI phone calls against rules you write, then shows you the exact line that broke one.</p>
            <div className="lp-actions"><Link href={`${demo}/overview`} className="lp-btn">Open the live demo</Link><a href={GITHUB} className="lp-btn lp-btn-quiet">See the code</a></div>
          </div>
        </div>
      </section>
      <CallPlayer />
      <RuleLab />
      <JudgeTrap />
      <TranscriptCheck demo={demo} />
      <ProductTour demo={demo} />
      <Developers github={GITHUB} />
      <section className="lp-section" aria-labelledby="questions-title">
        <div className="lp-wrap lp-faq">
          <h2 id="questions-title">Fair questions</h2>
          <div>{QUESTIONS.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}</div>
        </div>
      </section>
      <section className="lp-section lp-end" aria-labelledby="end-title">
        <div className="lp-wrap">
          <span className="brand-mark" aria-hidden="true" />
          <h2 id="end-title">You heard the call. Now open it.</h2>
          <p className="lp-lead">The same call is waiting in the demo with its three findings. You don’t need an account.</p>
          <div className="lp-actions"><Link href={`${demo}${CALL_URL}`} className="lp-btn">Open this call</Link><a href={GITHUB} className="lp-btn lp-btn-quiet">Run it yourself</a></div>
        </div>
      </section>
    </main>

    <footer className="lp-wrap lp-foot">
      <span>Every call on this page is made up, and the voices are computer-generated.</span>
      <span>Open source, MIT license. <a href={GITHUB}>GitHub</a></span>
    </footer>
  </div>;
}
