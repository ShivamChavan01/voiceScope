import type { Run } from '../lib/api';
import { rankedFindings, type ReliabilityFinding, type ReliabilityReport } from '../lib/reliability';
import { ruleName } from '../lib/call-navigation';
import { speakerLabel } from '../lib/evaluation';
import { markQuotes } from './transcript-conversation';

const tone = (finding: ReliabilityFinding) => finding.status === 'confirmed' ? 'confirmed' : 'review';

const callerLabel = (turn: Parameters<typeof speakerLabel>[0]) => speakerLabel(turn).replace(/^Customer/, 'Caller');

/** One line of the call with every quoted part marked. */
function MarkedLine({ run, findings, index }: { run: Run; findings: ReliabilityFinding[]; index: number }) {
  const about = findings.filter(finding => finding.evidence.some(item => item.turn_index === index));
  const quotes = about.flatMap(finding => finding.evidence.filter(item => item.turn_index === index).map(item => item.quote));
  return markQuotes(run.transcript_speakers?.[index]?.text ?? '', quotes, `mark mark-${about.some(finding => tone(finding) === 'confirmed') ? 'confirmed' : 'review'}`);
}

function FindingNote({ finding, report }: { finding: ReliabilityFinding; report: ReliabilityReport }) {
  const rule = report.policy_snapshots.find(item => item.id === finding.policy_id);
  const title = ruleName(rule?.title || finding.title);
  const detail = finding.method === 'ai_judge' || !rule ? finding.explanation : rule.text;
  return <div className={`note note-${tone(finding)}`}>
    <span>{finding.status === 'confirmed' ? 'Broke a rule' : 'Needs a look'}</span>
    <strong>{title}</strong>
    {detail.replace(/\.$/, '') !== title && <p>{detail}</p>}
    {finding.missing_evidence.includes('absence_unprovable') && <p>We didn’t find this in the text. That doesn’t prove it wasn’t said.</p>}
    {finding.judge && <small>{finding.judge.grounding === 'failed' ? 'AI judge. Its quote isn’t in this call.' : finding.evidence.length ? 'AI judge. Its quote is in this call, word for word.' : 'AI judge.'}</small>}
  </div>;
}

/** Findings with no line in the call to sit beside: usually something that should have been said. */
const unplacedFindings = (run: Run, report: ReliabilityReport | null) =>
  rankedFindings(report?.findings ?? []).filter(finding => !finding.evidence.some(item => item.turn_index < (run.transcript_speakers?.length ?? 0)));

/** The call as a script, with each finding written beside the line it is about. */
export function MarkedTranscript({ run, report, turn }: { run: Run; report: ReliabilityReport | null; turn?: number | null }) {
  const turns = run.transcript_speakers ?? [];
  const findings = rankedFindings(report?.findings ?? []);
  const unplaced = unplacedFindings(run, report);
  const lineOf = (finding: ReliabilityFinding) => finding.evidence.find(item => item.turn_index < turns.length)?.turn_index;

  return <>
    {!turns.length ? <p className="script-raw">{run.evaluation?.raw_transcript || run.transcript_preview || 'No transcript was stored for this call.'}</p>
      : <ol className="script" aria-label="Call conversation">{turns.map((item, index) => {
        const notes = findings.filter(finding => lineOf(finding) === index);
        return <li key={index} id={`line-${index}`} className="script-turn" data-current={index === turn || undefined}>
          <span className="script-speaker">{callerLabel(item)}</span>
          <p className={`script-line script-line-${item.role === 'agent' ? 'agent' : 'caller'}`}><MarkedLine run={run} findings={findings} index={index} /></p>
          {report && notes.length > 0 && <div className="script-notes">{notes.map(finding => <FindingNote key={finding.id} finding={finding} report={report} />)}</div>}
        </li>;
      })}</ol>}
    {report && unplaced.length > 0 && <section className="script-missing" aria-labelledby="missing-title">
      <h3 id="missing-title">Not tied to one line</h3>
      <div>{unplaced.map(finding => <FindingNote key={finding.id} finding={finding} report={report} />)}</div>
    </section>}
  </>;
}
