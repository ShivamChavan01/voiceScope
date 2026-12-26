'use client';

import { useState, useEffect, useCallback, useRef, useSyncExternalStore } from 'react';
import { useReadOnlyDemo } from '@/components/demo-access';
import { callNavigationUrl, callTitle, ruleName, runFiltersFromUrl, runFiltersUrl, syntheticScenarioNote } from '@/lib/call-navigation';
import { ArrowUpRight, AudioLines, ChevronDown, ChevronUp, Search, Upload, X } from 'lucide-react';
import { CopyButton } from '@/components/copy-button';
import { HarnessBar, HARNESS_KEYS } from '@/components/harness-bar';
import { CallReport, CallSummary, FindingsPanel, ReviewBadge, SpeechPanel } from '@/components/call-review';
import { CallRecording } from '@/components/call-recording';
import { MarkedTranscript } from '@/components/marked-transcript';
import { STTReviewPanel } from '@/components/stt-review';
import { TranscriptConversation } from '@/components/transcript-conversation';
import { WordStrip } from '@/components/word-strip';
import { UploadProgress } from '@/components/upload-progress';
import { getRuns, getRun, analyzeAudioStream, deleteRun, loadReviewDemo, type Run, type StreamEvent } from '@/lib/api';
import { validScore } from '@/lib/evaluation';
import { formatDuration, readReliability, readSummary, relativeTime, reportSummary, reviewVerdict } from '@/lib/reliability';

type Detail = { kind: 'closed' } | { kind: 'loading'; id: string } | { kind: 'error'; id: string; message: string } | { kind: 'ready'; run: Run };
type Tab = 'findings' | 'transcript' | 'speech' | 'stt' | 'checks';
/** Wide enough for the list and a call side by side. Matches app.css. */
const DOCKED = '(min-width: 1201px)';
const watchDocked = (changed: () => void) => {
  const media = window.matchMedia(DOCKED);
  media.addEventListener('change', changed);
  return () => media.removeEventListener('change', changed);
};
const TABS: { key: Tab; label: string }[] = [{ key: 'findings', label: 'Findings' }, { key: 'transcript', label: 'Transcript' }, { key: 'speech', label: 'Speech diagnostics' }, { key: 'stt', label: 'STT quality' }, { key: 'checks', label: 'Evaluation checks' }];

function ResultBadges({ run }: { run: Run }) {
  const report = readReliability(run.evaluation?.reliability);
  const summary = report ? reportSummary(report) : readSummary(run.reliability_summary);
  if (!summary) return null;
  const violations = summary.confirmed_policy_count;
  const review = summary.review_count;
  const passed = summary.status === 'assessed' && summary.finding_count === 0 ? summary.checked_rule_count : 0;
  return <>
    {violations > 0 && <span className="review-badge review-badge-confirmed">Broke {violations} {violations === 1 ? 'rule' : 'rules'}</span>}
    {review > 0 && <span className="review-badge review-badge-review">{review} to double-check</span>}
    {passed > 0 && <span className="review-badge review-badge-no_matches">Nothing flagged</span>}
  </>;
}

// Unavailable values are left out of the strip.
function CallFacts({ run }: { run: Run }) {
  const date = new Date(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(run.created_at) ? run.created_at : `${run.created_at}Z`);
  const source = run.evaluation?.source_call;
  const report = readReliability(run.evaluation?.reliability);
  const facts = [
    ['Date', Number.isFinite(date.getTime()) ? date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : null],
    ['Duration', run.duration_seconds != null && run.duration_seconds >= 0 ? formatDuration(run.duration_seconds) : null],
    ['Agent', [source?.agent_id, source?.platform].filter(Boolean).join(' · ')],
    ['Rules checked', report?.policy_snapshots.length ? `${report.checked_rule_ids.length} of ${report.policy_snapshots.length}` : null],
  ].filter(([, value]) => value);
  return <dl className="call-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}<div><dt>Call ID</dt><dd className="call-id-chip"><code>{run.run_id}</code><CopyButton value={run.run_id} label="Copy call ID" /></dd></div></dl>;
}

export default function RunsPage() {
  const readOnly=useReadOnlyDemo();
  const [runs, setRuns] = useState<Run[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [detail, setDetail] = useState<Detail>({ kind: 'closed' });
  const [tab, setTab] = useState<Tab>('findings');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [assessment,setAssessment]=useState('');
  const [filtersReady,setFiltersReady]=useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [events, setEvents] = useState<StreamEvent[]>([]);
  const [actionError, setActionError] = useState<string | undefined>();
  const [demoLoading, setDemoLoading] = useState(false);
  const [highlightedTurn, setHighlightedTurn] = useState<number | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const turnRefs = useRef(new Map<number, HTMLDivElement>());
  const detailRequest = useRef(0);
  const listRequest = useRef(0);
  const filtersRef = useRef({search:'',status:'',assessment:''});
  const open = detail.kind !== 'closed';
  const docked = useSyncExternalStore(watchDocked, () => window.matchMedia(DOCKED).matches, () => true);
  const selected = detail.kind === 'ready' ? detail.run : null;

  const refresh = useCallback(async () => {
    const request=++listRequest.current;
    setLoading(true);
    setListError(null);
    try {
      const response = await getRuns({ limit: 50, search, status, assessment });
      if(request===listRequest.current){setRuns(response.runs);setTotal(response.total);}
    } catch (error) {
      if(request===listRequest.current)setListError(error instanceof Error ? error.message : 'Calls could not be loaded.');
    } finally { if(request===listRequest.current)setLoading(false); }
  }, [search, status, assessment]);

  useEffect(() => {
    if(!filtersReady)return;
    let active = true;
    const request=++listRequest.current;
    getRuns({ limit: 50, search, status, assessment }).then(response => {
      if (active && request===listRequest.current) { setRuns(response.runs); setTotal(response.total); }
    }).catch(error => {
      if (active && request===listRequest.current) setListError(error instanceof Error ? error.message : 'Calls could not be loaded.');
    }).finally(() => { if (active && request===listRequest.current) setLoading(false); });
    return () => { active = false; listRequest.current+=1; };
  }, [search, status, assessment, filtersReady]);

  const loadDetail = useCallback((call: string | null) => {
    const request = ++detailRequest.current;
    setTab('findings');
    setHighlightedTurn(null);
    if (!call) { setDetail({ kind: 'closed' }); return; }
    setDetail({ kind: 'loading', id: call });
    getRun(call).then(run => {
      if (request === detailRequest.current) setDetail({ kind: 'ready', run });
    }).catch(error => {
      if (request === detailRequest.current) setDetail({ kind: 'error', id: call, message: error instanceof Error ? error.message : 'Call details could not be loaded.' });
    });
  }, []);
  useEffect(() => {
    const sync = () => {
      const filters=runFiltersFromUrl(window.location.href);
      const previous=filtersRef.current;
      if(filters.search!==previous.search||filters.status!==previous.status||filters.assessment!==previous.assessment){setLoading(true);setListError(null);}
      filtersRef.current=filters;
      setSearch(filters.search);setStatus(filters.status);setAssessment(filters.assessment);
      setFiltersReady(true);
      loadDetail(new URL(window.location.href).searchParams.get('call'));
    };
    sync();
    window.addEventListener('popstate', sync);
    return () => { detailRequest.current += 1; window.removeEventListener('popstate', sync); };
  }, [loadDetail]);

  const filter = (next: {search:string;status:string;assessment:string}, replace=false) => {
    const current=filtersRef.current;
    if(next.search===current.search&&next.status===current.status&&next.assessment===current.assessment)return;
    const url=runFiltersUrl(window.location.href,next);
    if(replace)window.history.replaceState(null,'',url);
    else window.history.pushState(null,'',url);
    filtersRef.current=next;
    setSearch(next.search);setStatus(next.status);setAssessment(next.assessment);
    setLoading(true);setListError(null);
  };

  const close = useCallback(() => {
    if (new URL(window.location.href).searchParams.has('call')) {
      window.history.pushState(null, '', callNavigationUrl(window.location.href, null));
    }
    loadDetail(null);
    triggerRef.current?.focus();
  }, [loadDetail]);

  useEffect(() => {
    if (!open) return;
    // Beside the list the call is just another pane; on a smaller screen it covers the page and keeps focus.
    if (!docked) closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
      if (event.key !== 'Tab' || docked) return;
      const closedSections = Array.from(drawerRef.current?.querySelectorAll('details:not([open])') || []);
      const elements = Array.from(drawerRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input, select, textarea, summary, audio[controls], [tabindex="0"]') || []).filter(element =>
        element.getClientRects().length > 0 && !closedSections.some(section => section.contains(element) && section.querySelector('summary') !== element));
      if (!elements?.length) return;
      const first = elements[0];
      const last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, close, docked]);

  useEffect(() => {
    if (tab === 'transcript' && highlightedTurn != null) {
      turnRefs.current.get(highlightedTurn)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [tab, highlightedTurn]);

  const openRun = async (run: Pick<Run, 'run_id'>, trigger?: HTMLElement) => {
    if (trigger) triggerRef.current = trigger;
    if (new URL(window.location.href).searchParams.get('call') !== run.run_id) {
      window.history.pushState(null, '', callNavigationUrl(window.location.href, run.run_id));
    }
    loadDetail(run.run_id);
  };
  const showLine = (index: number) => {
    setHighlightedTurn(index);
    setTab(current => current === 'transcript' ? current : 'findings');
    requestAnimationFrame(() => document.getElementById(`line-${index}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  };
  const upload = async (file: File) => {
    if (uploading) return;
    if (file.size > 25 * 1024 * 1024) { setActionError('Choose an audio file smaller than 25 MB.'); return; }
    setUploading(true); setEvents([]); setActionError(undefined);
    try {
      for await (const event of analyzeAudioStream(file)) {
        setEvents(previous => [...previous, event]);
        if (event.event === 'complete' && event.result) { await refresh(); await openRun(event.result); }
        if (event.event === 'error') setActionError(event.detail || 'Analysis failed.');
      }
    } catch (error) { setActionError(error instanceof Error ? error.message : 'Analysis failed.'); }
    finally { setUploading(false); }
  };
  const demo = async () => {
    setDemoLoading(true); setActionError(undefined);
    try { await loadReviewDemo(); await refresh(); }
    catch (error) { setActionError(error instanceof Error ? error.message : 'Demo scenarios could not be loaded.'); }
    finally { setDemoLoading(false); }
  };
  const remove = async (event: React.MouseEvent, id: string) => {
    event.stopPropagation();
    if (!window.confirm('Delete this stored call?')) return;
    setDeleting(id); setActionError(undefined);
    try { await deleteRun(id); await refresh(); if (selected?.run_id === id) close(); }
    catch (error) { setActionError(error instanceof Error ? error.message : 'The call could not be deleted.'); }
    finally { setDeleting(null); }
  };
  const timed = runs.some(run => run.duration_seconds != null);
  const id = detail.kind === 'ready' ? detail.run.run_id : detail.kind !== 'closed' ? detail.id : '';

  const position = runs.findIndex(run => run.run_id === id);
  const step = (by: number) => { const next = runs[position + by]; if (next) void openRun(next); };

  return <div className="calls-page" data-open={open || undefined}><div className="calls-list">
    <div className="page-head"><h1>Calls</h1><p>{loading ? 'Loading calls…' : `${total} ${total === 1 ? 'call' : 'calls'}`}</p>{!readOnly && !loading && total === 0 && <button className="btn btn-ghost" onClick={demo} disabled={demoLoading}>{demoLoading ? 'Loading scenarios…' : 'Explore sample calls'}</button>}</div>
    {!readOnly && <div className="review-upload" role="button" tabIndex={uploading ? -1 : 0} aria-disabled={uploading} aria-label="Upload audio file for analysis" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file) void upload(file); }} onClick={() => { if (!uploading) document.getElementById('file-input')?.click(); }} onKeyDown={event => { if (!uploading && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); document.getElementById('file-input')?.click(); } }}>
      <input id="file-input" type="file" accept="audio/*" hidden disabled={uploading} onChange={event => { const file = event.target.files?.[0]; if (file) void upload(file); event.target.value = ''; }} />
      <div className="review-upload-icon"><Upload size={21} /></div><div><strong>{uploading ? 'Processing your recording…' : 'Drop a recording here or choose a file'}</strong><p>WAV, MP3 or M4A, up to 25 MB</p></div><span className="review-upload-action">Choose audio <ArrowUpRight size={15} /></span>
    </div>
    }
    <UploadProgress events={uploading ? events : []} error={uploading ? actionError : undefined} />
    {!uploading && actionError && <div className="review-error" role="alert">{actionError}</div>}
    <div className="review-toolbar"><label className="review-search"><Search size={16} /><input aria-label="Search calls" placeholder="Search calls…" value={search} onChange={event => filter({search:event.target.value,status,assessment},true)} /></label><select className="filter-input" aria-label="Filter by processing status" value={status} onChange={event => filter({search,status:event.target.value,assessment})}><option value="">Any status</option><option value="completed">Processed</option><option value="partial">Processing incomplete</option><option value="failed">Processing failed</option>{!['','completed','partial','failed'].includes(status) && <option value={status}>Invalid processing filter</option>}</select><select className="filter-input" aria-label="Filter by policy assessment" value={assessment} onChange={event=>filter({search,status,assessment:event.target.value})}><option value="">Any result</option><option value="policy_matches">Broke a rule</option><option value="needs_review">Needs a look</option><option value="no_matches">Nothing flagged</option><option value="not_assessed">Not checked</option><option value="insufficient_evidence">Couldn’t check</option>{!['','policy_matches','no_matches','not_assessed','needs_review','insufficient_evidence'].includes(assessment) && <option value={assessment}>Invalid assessment filter</option>}</select>{(search||status||assessment) && <button className="btn btn-ghost" onClick={()=>filter({search:'',status:'',assessment:''})}>Reset filters</button>}</div>
    {listError ? <div className="review-error" role="alert"><strong>Calls are unavailable</strong><p>{listError}</p><button className="btn btn-ghost" onClick={() => void refresh()}>Retry loading</button></div> : <div className="table-wrap"><div className="table-scroll"><table className="review-calls-table"><thead><tr><th>Call</th><th>What was said</th><th>Rule</th><th>Result</th>{timed && <th>Length</th>}<th>When</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{loading ? <tr><td colSpan={7} className="review-table-empty">Loading stored calls…</td></tr> : !runs.length ? <tr><td colSpan={7}><div className="review-empty"><AudioLines size={28} /><h3>{search || status || assessment ? 'No calls match these filters' : 'Your first call starts here'}</h3><p>{readOnly?'Try another filter. This demo contains fixed synthetic examples.':'Upload a recording or load the synthetic scenarios to inspect an evidence-backed finding.'}</p></div></td></tr> : runs.map(run => <tr key={run.run_id} aria-current={run.run_id === id || undefined} role="button" tabIndex={0} aria-label={`Review ${callTitle(run)}`} onClick={event => void openRun(run, event.currentTarget)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); void openRun(run, event.currentTarget); } }}><td className="col-call"><i data-kind={reviewVerdict(run).kind} aria-hidden="true" /><strong className="call-intent">{callTitle(run)}</strong>{syntheticScenarioNote(run.run_id) && <span className="call-id">{syntheticScenarioNote(run.run_id)}</span>}</td><td className="col-said">{run.reliability_summary?.headline?.quote && <mark className={`mark mark-${reviewVerdict(run).kind}`}>{run.reliability_summary.headline.quote}</mark>}</td><td className="col-rule">{run.reliability_summary?.headline && ruleName(run.reliability_summary.headline.title)}</td><td className="col-result"><ReviewBadge run={run} />{run.status !== 'completed' && <span className="call-processing-label">{run.status === 'failed' ? 'Processing failed' : run.status === 'partial' ? 'Processing incomplete' : run.status}</span>}</td>{timed && <td className="col-time">{run.duration_seconds == null ? '' : formatDuration(run.duration_seconds)}</td>}<td className="col-time">{relativeTime(run.created_at)}{!readOnly && run.run_id.startsWith('demo-') && ', demo'}</td><td>{!readOnly && <button className="review-delete" disabled={deleting === run.run_id} onClick={event => void remove(event, run.run_id)} aria-label={`Delete call ${run.run_id}`} title="Delete stored call">{deleting === run.run_id ? '…' : '×'}</button>}</td></tr>)}</tbody></table></div></div>}
    <p className="calls-footer-note">A call with nothing flagged isn’t proven clean. It only means your rules didn’t match.</p>
    </div>
    <div className={`drawer-overlay ${open ? 'open' : ''}`} onClick={close} />
    <div className={`drawer review-drawer ${open ? 'open' : ''}`} ref={drawerRef} role="dialog" aria-modal={!docked} aria-hidden={!open} inert={!open} aria-label={`Call detail: ${id.slice(0, 12)}`}>
      <header className="call-head">
        <h2>{selected ? callTitle(selected) : detail.kind === 'loading' ? 'Loading call…' : 'Call review'}</h2>
        <div className="call-actions">
          <button type="button" onClick={() => step(-1)} disabled={position < 1} aria-label="Previous call"><ChevronUp size={17} /></button>
          <button type="button" onClick={() => step(1)} disabled={position < 0 || position >= runs.length - 1} aria-label="Next call"><ChevronDown size={17} /></button>
          <button type="button" ref={closeRef} onClick={close} aria-label="Close call"><X size={17} /></button>
        </div>
        {selected && <div className="call-chips"><ResultBadges run={selected} />{selected.run_id.startsWith('demo-') && <span className="source-label">Made-up call</span>}</div>}
      </header>
      {selected && <WordStrip run={selected} report={readReliability(selected.evaluation?.reliability)} turn={highlightedTurn} onTurn={showLine} />}
      <div className="drawer-tabs" role="tablist" aria-label="Call inspection sections">{TABS.map(item => <button key={item.key} className={`drawer-tab ${tab === item.key ? 'active' : ''}`} role="tab" id={`call-tab-${item.key}`} aria-selected={tab === item.key} aria-controls={`drawer-panel-${item.key}`} onClick={() => setTab(item.key)}>{item.label}</button>)}</div>
      <div className="drawer-body">{detail.kind === 'loading' ? <div className="review-empty" role="status">Loading the full evaluation and transcript…</div> : detail.kind === 'error' ? <div className="review-error" role="alert"><strong>Call details are unavailable</strong><p>{detail.message}</p><button className="btn btn-ghost" onClick={() => { void openRun({run_id:detail.id}); }}>Retry</button></div> : selected && <div id={`drawer-panel-${tab}`} role="tabpanel" aria-labelledby={`call-tab-${tab}`}>
        {tab === 'findings' && <>
          <MarkedTranscript run={selected} report={readReliability(selected.evaluation?.reliability)} turn={highlightedTurn} />
          <CallReport run={selected} onChecks={() => setTab('checks')} />
          {/* Without findings there is nothing beside the lines, so the explanation starts open. */}
          <details className="call-detail" open={!readReliability(selected.evaluation?.reliability)?.findings.length}>
            <summary>How each rule was checked</summary>
            <CallSummary run={selected} />
            <FindingsPanel run={selected} onEvidence={turn => { setHighlightedTurn(turn); setTab('transcript'); }} />
          </details>
          <CallFacts run={selected} />
        </>}
        {tab === 'stt' && <STTReviewPanel key={selected.run_id} runId={selected.run_id} />}
        {tab === 'transcript' && <div className="call-conversation"><CallRecording key={selected.run_id} run={selected} /><div className="review-section-heading"><h3>Conversation</h3><span>Original transcript</span></div><TranscriptConversation run={selected} highlightedTurn={highlightedTurn} registerTurn={(index, element) => { if (element) turnRefs.current.set(index, element); else turnRefs.current.delete(index); }} /></div>}
        {tab === 'speech' && <SpeechPanel run={selected} />}
        {tab === 'checks' && <div className="review-stack"><p className="call-debug-id">Call ID: {selected.run_id}</p><section className="review-note">These checks validate the evaluator output. Their score is not a probability that the call is truthful or compliant.</section><div className="diagnostic-grid"><div className="diagnostic-card"><span>Processing</span><strong>{selected.status}</strong><p>{selected.evaluation?.evaluation_status || 'Historical evaluation'}</p></div><div className="diagnostic-card"><span>Heuristic consistency</span><strong>{validScore(selected.truth_score) == null ? 'Unavailable' : `${Math.round((selected.truth_score ?? 0) * 100)}%`}</strong><p>Applicable evaluator checks</p></div><div className="diagnostic-card"><span>Model</span><strong className="review-small-value">{selected.model || 'Unavailable'}</strong><p>{selected.provider || 'Provider unavailable'}</p></div><div className="diagnostic-card"><span>Call duration</span><strong>{formatDuration(selected.duration_seconds)}</strong><p>Reported duration</p></div></div><HarnessBar scores={HARNESS_KEYS.map(key => selected.layer_scores?.[key] != null ? Math.round(selected.layer_scores[key] * 100) : null)} /><div className="review-section-heading"><h3>Evaluator messages</h3></div>{[...(selected.evaluation?.errors || []), ...(selected.evaluation?.harness?.validation_errors || [])].length ? <ul className="review-messages">{[...(selected.evaluation?.errors || []), ...(selected.evaluation?.harness?.validation_errors || [])].map((error, index) => <li key={index}>{error}</li>)}</ul> : <p className="review-description">No evaluator messages are stored. Older runs may not contain full validation details.</p>}{selected.hallucination_evidence && <section className="finding-policy"><strong>Legacy model evidence</strong><p>{selected.hallucination_evidence}</p><small>This model-generated text is separate from structured policy findings.</small></section>}</div>}
      </div>}</div>
    </div>
  </div>;
}
