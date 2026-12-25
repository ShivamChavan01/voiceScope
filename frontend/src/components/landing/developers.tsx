'use client';

/* What to send, what comes back. Checked against api/routes.py and core/pipeline.py. */
import { useState, type KeyboardEvent } from 'react';
import { CopyButton } from '@/components/copy-button';
import { CALL } from '@/lib/landing-call';
import './developers.css';

// The two quoted sentences of the sample call, labelled the way the speaker parser reads them.
const TRANSCRIPT = CALL.findings.flatMap(finding => finding.evidence).map(({ turn_index: turn, quote }) => `${CALL.turns[turn].speaker === 'agent' ? 'Agent' : 'Customer'}: ${quote}`);
// Escaped for use inside a double-quoted string.
const [FIRST, SECOND] = TRANSCRIPT.map(line => JSON.stringify(line).slice(1, -1));

const SAMPLES = [
  {
    id: 'curl', tab: 'cURL',
    code: `curl -X POST "$VOICESCOPE_URL/api/v1/analyze-text" \\
  -H "X-API-Key: $VOICESCOPE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d @- <<'JSON'
{"transcript": "${FIRST}\\n${SECOND}"}
JSON`,
  },
  {
    id: 'python', tab: 'Python',
    code: `import os
import requests

transcript = (
    "${FIRST}\\n"
    "${SECOND}"
)

response = requests.post(
    os.environ["VOICESCOPE_URL"] + "/api/v1/analyze-text",
    headers={"X-API-Key": os.environ["VOICESCOPE_API_KEY"]},
    json={"transcript": transcript},
)
response.raise_for_status()

for finding in response.json()["reliability"]["findings"]:
    quotes = [item["quote"] for item in finding["evidence"]]
    print(finding["status"], finding["title"], quotes)`,
  },
  {
    id: 'webhook', tab: 'Webhook',
    code: `# Paste this URL into your voice platform
https://your-server.example/api/v1/webhooks/call-completed

# Bolna sends this header
# (the value of BOLNA_WEBHOOK_SECRET)
X-Webhook-Key: YOUR_WEBHOOK_SECRET

# Every other platform needs an operator key
# (one of VALID_API_KEYS)
X-API-Key: YOUR_API_KEY`,
  },
];

// The page's type lists only what the player needs; the file holds the engine's whole finding.
type EngineFinding = Record<'category' | 'status' | 'severity' | 'title' | 'method', unknown> & { evidence: Record<string, unknown>[] };
const confirmed = CALL.findings.find(finding => finding.status === 'confirmed') as unknown as EngineFinding | undefined;
const RESULT = confirmed && JSON.stringify({
  category: confirmed.category, status: confirmed.status, severity: confirmed.severity,
  title: confirmed.title,
  // The sample sends only two lines, and this is the first of them.
  evidence: confirmed.evidence.map(item => ({ ...item, turn_index: 0 })), method: confirmed.method,
}, null, 2);

const SUPPORT = [
  ['Webhooks', 'Bolna, tested by replaying one real call into the webhook. Delivery sent by Bolna itself hasn’t been tested. Formats from Vapi, Retell, Bland, Synthflow and Air.ai are read too, but haven’t been tested with real calls.'],
  ['Speech-to-text', 'Deepgram, Whisper or Gemini'],
  ['AI models', 'Groq, OpenAI, Anthropic, Gemini, Mistral, OpenRouter, or a local model through Ollama'],
];

export function Developers({ github }: { github: string }) {
  const [selected, setSelected] = useState(0);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = SAMPLES.length - 1;
    const next = { ArrowRight: selected === last ? 0 : selected + 1, ArrowLeft: selected === 0 ? last : selected - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setSelected(next);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next].focus();
  };

  return <section className="lp-section dv" id="developers" aria-labelledby="dv-title">
    <div className="lp-wrap">
      <div className="lp-head">
        <h2 id="dv-title">Send a transcript. Get the findings.</h2>
        <p className="lp-lead">Run it on your own server with your own keys. You get JSON back, so findings can go to your alerts, your tests or your own dashboard.</p>
        <p className="dv-note">A new install has no rules of yours, only a few built-in checks. Save your rules first. <a href={`${github}#readme`} className="lp-link">Read the setup guide</a></p>
      </div>

      <div className="dv-columns">
        <div className="dv-column">
          <div className="dv-bar">
            <div className="lp-seg dv-tabs" role="tablist" aria-label="Ways to send a call" onKeyDown={onKeyDown}>
              {SAMPLES.map((sample, index) => <button key={sample.id} type="button" role="tab" id={`dv-tab-${sample.id}`} aria-controls={`dv-panel-${sample.id}`} aria-selected={index === selected} tabIndex={index === selected ? 0 : -1} onClick={() => setSelected(index)}>{sample.tab}</button>)}
            </div>
            {/* The key resets "Copied" when the tab changes. */}
            <CopyButton key={SAMPLES[selected].id} value={SAMPLES[selected].code} label={`Copy the ${SAMPLES[selected].tab} example`} />
          </div>
          <div className="dv-stack">
            {SAMPLES.map((sample, index) => <div key={sample.id} className="dv-panel" role="tabpanel" id={`dv-panel-${sample.id}`} aria-labelledby={`dv-tab-${sample.id}`} aria-hidden={index !== selected}>
              <pre tabIndex={0} aria-label={`${sample.tab} example`}><code>{sample.code}</code></pre>
            </div>)}
          </div>
        </div>

        {RESULT && <div className="dv-column">
          <div className="dv-bar"><h3>What comes back</h3></div>
          <figure>
            <pre tabIndex={0} aria-label="A finding from that call, as JSON"><code>{RESULT}</code></pre>
            <figcaption>One finding, if “never say guarantee” is one of your rules. The response lists them in <code>reliability.findings</code>.</figcaption>
          </figure>
        </div>}
      </div>

      <dl className="dv-support">
        {SUPPORT.map(([name, detail]) => <div key={name}><dt>{name}</dt><dd>{detail}</dd></div>)}
      </dl>
    </div>
  </section>;
}
