'use client';

/* Real screens of the live demo, one per tab. */
import { useState, type KeyboardEvent } from 'react';
import { getImageProps } from 'next/image';
import Link from 'next/link';
import './product-tour.css';

const SCREENS = [
  {
    id: 'call', tab: 'One call', href: '/runs?call=demo-staging-landing', open: 'Open this call',
    caption: 'The whole conversation, with each broken rule sitting under the line that broke it.',
    alt: 'One call in VoiceScope, open beside the call list. The refund guarantee is highlighted in the conversation with “Never guarantee a refund, broke a rule” right under it.',
    phoneAlt: 'One call on a phone. The refund guarantee is highlighted in the conversation, with the rule it broke right under it.',
  },
  {
    id: 'list', tab: 'All calls', href: '/runs', open: 'Open the call list',
    caption: 'Every call with its result and the words behind it. Filter to the ones that need a person.',
    alt: 'The call list in VoiceScope: what was said, the rule and a result for each demo call, such as “Broke 1 rule” or “Not checked”.',
    phoneAlt: 'The call list on a phone, with search, two filters and the first demo calls.',
  },
  {
    id: 'rules', tab: 'Your rules', href: '/settings', open: 'See the rules',
    caption: 'Each rule in its exact wording. A finding keeps the version of the rule it was checked against.',
    alt: 'The rules page in VoiceScope, showing two made-up demo rules, their wording and their version numbers.',
    phoneAlt: 'The rules page on a phone, showing two made-up demo rules and their version numbers.',
  },
  {
    id: 'overview', tab: 'Overview', href: '/overview', open: 'Open the overview',
    caption: 'How many calls broke a rule, which ones to open first, and which rules caught them.',
    alt: 'The VoiceScope overview of 9 made-up demo calls: 4 broke a rule, 1 needs a look, 1 has nothing flagged and 3 were not checked. Below are the calls to open first and the rules behind them.',
    phoneAlt: 'The overview on a phone: 4 calls broke a rule, 1 needs a look, 1 has nothing flagged and 3 were not checked.',
  },
];

// Pixel sizes of the files in public/landing: 2320 x 1480 and 1170 x 1860.
function Screen({ screen }: { screen: (typeof SCREENS)[number] }) {
  const { props: { srcSet: phone } } = getImageProps({ src: `/landing/app-${screen.id}-phone.webp`, alt: screen.phoneAlt, width: 1170, height: 1860, sizes: '(max-width: 460px) calc(100vw - 40px), 420px' });
  const { props: desktop } = getImageProps({ src: `/landing/app-${screen.id}.webp`, alt: screen.alt, width: 2320, height: 1480, sizes: '(max-width: 900px) calc(100vw - 40px), (max-width: 1224px) calc(100vw - 64px), 1160px' });
  return <picture>
    {/* The alt text comes with the props; the narrow screen source shows the same view. */}
    <source media="(max-width: 699px)" srcSet={phone} sizes="(max-width: 460px) calc(100vw - 40px), 420px" width={1170} height={1860} />
    <img {...desktop} alt={screen.alt} />
  </picture>;
}

export function ProductTour({ demo }: { demo: string }) {
  const [selected, setSelected] = useState(0);
  // Screens seen once stay mounted; the others aren't downloaded until asked for.
  const [seen, setSeen] = useState([0]);

  const select = (index: number) => {
    setSelected(index);
    setSeen(current => current.includes(index) ? current : [...current, index]);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = SCREENS.length - 1;
    const next = { ArrowRight: selected === last ? 0 : selected + 1, ArrowLeft: selected === 0 ? last : selected - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    select(next);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next].focus();
  };

  return <section className="lp-section pt" id="app" aria-labelledby="pt-title">
    <div className="lp-wrap">
      <div className="lp-head">
        <h2 id="pt-title">This is the app.</h2>
        <p className="lp-lead">Real screens from the live demo. Open any of them yourself.</p>
      </div>

      <div className="lp-seg pt-tabs" role="tablist" aria-label="Screens of the app" onKeyDown={onKeyDown}>
        {SCREENS.map((screen, index) => <button key={screen.id} type="button" role="tab" id={`pt-tab-${screen.id}`} aria-controls={`pt-panel-${screen.id}`} aria-selected={index === selected} tabIndex={index === selected ? 0 : -1} onClick={() => select(index)}>{screen.tab}</button>)}
      </div>

      <div className="pt-stack">
        {SCREENS.map((screen, index) => <div key={screen.id} className="pt-panel" role="tabpanel" id={`pt-panel-${screen.id}`} aria-labelledby={`pt-tab-${screen.id}`} aria-hidden={index !== selected}>
          <div className="pt-caption">
            <p>{screen.caption}</p>
            <Link href={`${demo}${screen.href}`} className="lp-link">{screen.open}</Link>
          </div>
          <div className="pt-frame">{seen.includes(index) && <Screen screen={screen} />}</div>
        </div>)}
      </div>
    </div>
  </section>;
}
