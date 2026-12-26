'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { CopyButton } from '@/components/copy-button';
import { useReadOnlyDemo } from '@/components/demo-access';
import { OverviewCoverage } from '@/components/overview-coverage';
import { WordStrip } from '@/components/word-strip';
import { getRun, getRuns, getRunSummary, loadReviewDemo, type Run, type RunSummary } from '@/lib/api';
import { callTitle, ruleName } from '@/lib/call-navigation';
import { readReliability, readSummary, relativeTime, reviewVerdict } from '@/lib/reliability';
import './overview.css';

const SAMPLE_REQUEST = `curl -X POST "$VOICESCOPE_URL/api/v1/analyze-text" \\
  -H "X-API-Key: $VOICESCOPE_API_KEY" -H "Content-Type: application/json" \\
  -d '{"transcript": "Agent: Thanks for calling. How can I help?\\nCaller: What is my balance?"}'`;

type Overview = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; summary: RunSummary; runs: Run[] };

const loadOverview = async (): Promise<Overview> => {
  try {
    const [summary, calls] = await Promise.all([getRunSummary(), getRuns({ limit: 50 })]);
    return { kind: 'ready', summary, runs: calls.runs };
  } catch (error) { return { kind: 'error', message: error instanceof Error ? error.message : 'The overview could not be loaded.' }; }
};

/** Calls that need a person, worst first. */
function flaggedCalls(runs: Run[]) {
  const weight = (run: Run) => {
    const summary = readSummary(run.reliability_summary);
    return (reviewVerdict(run).kind === 'confirmed' ? 1000 : 0) + (summary?.finding_count ?? 0);
  };
  return runs.filter(run => ['confirmed', 'review'].includes(reviewVerdict(run).kind)).sort((a, b) => weight(b) - weight(a));
}

export default function OverviewPage() {
  const readOnly = useReadOnlyDemo();
  const [state, setState] = useState<Overview>({ kind: 'loading' });
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);

  const load = useCallback(async () => { setState({ kind: 'loading' }); setState(await loadOverview()); }, []);
  useEffect(() => {
    let active = true;
    void loadOverview().then(next => { if (active) setState(next); });
    return () => { active = false; };
  }, []);

  const demo = async () => {
    setDemoLoading(true); setDemoError(null);
    try { await loadReviewDemo(); await load(); }
    catch (error) { setDemoError(error instanceof Error ? error.message : 'Synthetic scenarios could not be loaded.'); }
    finally { setDemoLoading(false); }
  };

  if (state.kind === 'error') return <section className="dash-plain"><div className="review-error" role="alert"><strong>Overview unavailable</strong><p>{state.message}</p><button className="btn btn-ghost" onClick={() => void load()}>Retry loading</button></div></section>;
  if (state.kind === 'loading') return <p className="review-table-empty" role="status">Loading your calls…</p>;

  const { summary, runs } = state;
  if (summary.total_calls === 0) return <Start readOnly={readOnly} loading={demoLoading} error={demoError} onSamples={demo} />;

  const flagged = flaggedCalls(runs);
  const kinds = runs.map(run => reviewVerdict(run).kind);
  const count = (wanted: string) => kinds.filter(kind => kind === wanted).length;
  const results = [
    { key: 'confirmed', label: 'Broke a rule', value: count('confirmed'), filter: 'policy_matches' },
    { key: 'review', label: 'Needs a look', value: count('review'), filter: 'needs_review' },
    { key: 'no_matches', label: 'Nothing flagged', value: count('no_matches'), filter: 'no_matches' },
    { key: 'insufficient', label: 'Couldn’t check', value: count('insufficient'), filter: 'insufficient_evidence' },
    { key: 'not_assessed', label: 'Not checked', value: count('not_assessed'), filter: 'not_assessed' },
  ].filter(item => item.value || item.key !== 'insufficient');
  const rules = ruleCounts(runs);
  const checked = runs.filter(run => readSummary(run.reliability_summary)).length;

  return <div className="dash">
    <header className="page-head"><h1>Overview</h1><p>{summary.total_calls > runs.length ? `Latest ${runs.length} of ${summary.total_calls} calls` : `${runs.length} ${runs.length === 1 ? 'call' : 'calls'}`}</p></header>

    <section className="panel results" aria-label="Results">
      <ul>{results.map(item => <li key={item.key}><Link href={`/runs?assessment=${item.filter}`} data-kind={item.key}><strong>{item.value}</strong><span>{item.label}</span></Link></li>)}</ul>
      <div className="results-bar" aria-hidden="true">{results.filter(item => item.value).map(item => <i key={item.key} data-kind={item.key} style={{ flexGrow: item.value }} />)}</div>
    </section>

    <section className="panel dash-calls" aria-labelledby="attention-title">
      <header><h2 id="attention-title">Needs your attention</h2><Link href="/runs">All calls</Link></header>
      {flagged.length ? <ul>{flagged.slice(0, 8).map(run => {
        // An older server sends no headline at all; that says nothing about the call.
        const headline = run.reliability_summary?.headline;
        return <li key={run.run_id}><Link href={`/runs?call=${encodeURIComponent(run.run_id)}`}>
        <i data-kind={reviewVerdict(run).kind} aria-hidden="true" />
        <strong>{callTitle(run)}</strong>
        <span>{headline?.quote ? `“${headline.quote}”` : headline && 'Nothing in the call to quote'}</span>
        <small>{relativeTime(run.created_at)}</small>
      </Link></li>;
      })}</ul> : <p className="panel-empty">Your rules didn’t match anything in these calls. That doesn’t prove they were clean.</p>}
    </section>

    <section className="panel dash-rules" aria-labelledby="rules-title">
      <header><h2 id="rules-title">Rules behind it</h2><span>out of {checked} checked {checked === 1 ? 'call' : 'calls'}</span></header>
      {rules.length ? <ul>{rules.slice(0, 8).map(rule => <li key={rule.title}>
        <span>{ruleName(rule.title)}</span><b>{rule.broke + rule.look}</b>
        <div aria-hidden="true"><div style={{ width: `${Math.min(1, (rule.broke + rule.look) / checked) * 100}%` }}>{rule.broke > 0 && <i data-kind="confirmed" style={{ flexGrow: rule.broke }} />}{rule.look > 0 && <i data-kind="review" style={{ flexGrow: rule.look }} />}</div></div>
      </li>)}</ul> : <p className="panel-empty">{flagged.length ? 'This server doesn’t report rule names yet.' : 'No rule has matched yet.'}</p>}
    </section>

    {flagged[0] && <WorstCall key={flagged[0].run_id} run={flagged[0]} />}
    {summary.real_calls > 0 && <footer><OverviewCoverage summary={summary} /></footer>}
  </div>;
}

/** How many calls each rule caught, most first. */
function ruleCounts(runs: Run[]) {
  const counts = new Map<string, { title: string; broke: number; look: number }>();
  for (const run of runs) for (const { title, status } of readSummary(run.reliability_summary)?.rules ?? []) {
    const entry = counts.get(title) ?? { title, broke: 0, look: 0 };
    entry[status === 'confirmed' ? 'broke' : 'look'] += 1;
    counts.set(title, entry);
  }
  return [...counts.values()].sort((a, b) => b.broke - a.broke || b.look - a.look);
}

function WorstCall({ run }: { run: Run }) {
  const router = useRouter();
  const [full, setFull] = useState<Run | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    getRun(run.run_id).then(value => { if (active) setFull(value); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [run.run_id]);
  const href = `/runs?call=${encodeURIComponent(run.run_id)}`;
  return <section className="panel dash-worst" aria-labelledby="worst-title">
    <header><h2 id="worst-title">Start with this one: {callTitle(run)}</h2><Link href={href}>Open call</Link></header>
    <div className="dash-strip">{full ? <WordStrip run={full} report={readReliability(full.evaluation?.reliability)} onTurn={() => router.push(href)} /> : <p role="status">{failed ? 'This preview didn’t load. Open the call to read it.' : 'Loading this call…'}</p>}</div>
    <p>One bar per word. Agent on top, caller below.</p>
  </section>;
}

function Start({ readOnly, loading, error, onSamples }: { readOnly: boolean; loading: boolean; error: string | null; onSamples: () => void }) {
  return <div className="dash-plain">
    <div className="review-page-header"><div><h1 className="page-title">No calls to review yet</h1><p className="page-subtitle">{readOnly ? 'The demo calls are missing. Ask whoever runs this demo to restart it.' : 'Send one in and it shows up here, with anything it got wrong marked in the text.'}</p></div>{!readOnly && <button className="btn btn-primary" disabled={loading} onClick={onSamples}>{loading ? 'Loading samples…' : 'Load sample calls'}</button>}</div>
    {error && <p className="review-inline-error" role="alert">{error}</p>}
    {!readOnly && <section className="start-card" aria-label="Get started"><ol className="start-steps">
      <li><span className="start-num">1</span><div><strong>Send a call</strong><p>Upload audio on the Calls page, point a Bolna webhook at <code>/api/v1/webhooks/call-completed</code>, or post text:</p>
        <div className="start-code"><pre>{SAMPLE_REQUEST}</pre><CopyButton value={SAMPLE_REQUEST} label="Copy sample request" /></div></div></li>
      <li><span className="start-num">2</span><div><strong>Write your rules</strong><p>Phrases the agent must or must never say, or a plain-English rule checked by an AI judge.</p><Link href="/settings" className="review-text-link">Write a rule <ArrowRight size={14} /></Link></div></li>
      <li><span className="start-num">3</span><div><strong>Read what broke</strong><p>Each finding sits next to the line it came from.</p></div></li>
    </ol></section>}
  </div>;
}
