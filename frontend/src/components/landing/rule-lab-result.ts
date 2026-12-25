import { CALL, RULE_TURNS, type FindingStatus } from '@/lib/landing-call';
import { normalizeText, phraseIn, matchedRange } from '@/lib/quote-check';
import { checkRule, checkedTurns, sentences, type PhraseRule } from '@/lib/rule-check';

export type Outcome = FindingStatus | 'clear';
export type Mark = { from: number; to: number; status: Outcome };
export type LabResult = {
  /** Null while a blank is still empty. */
  status: Outcome | null;
  message: string;
  marks: Mark[][];
  checked: number[];
  /** Turns that set an if-then rule off. */
  triggers: number[];
};

/** "turn 3", "turns 1 and 3", "turns 1, 3 and 5". Takes turn indexes. */
function turnList(indexes: number[]): string {
  const numbers = [...new Set(indexes)].sort((a, b) => a - b).map(index => index + 1);
  if (numbers.length === 1) return `turn ${numbers[0]}`;
  return `turns ${numbers.slice(0, -1).join(', ')} and ${numbers[numbers.length - 1]}`;
}

const agentTurns = (count: number) => count === 1 ? 'agent turn' : `${count} agent turns`;
const TOO_FEW = 'The call has too few agent turns to be sure.';

export function runRule(rule: PhraseRule): LabResult {
  const marks: Mark[][] = CALL.turns.map(() => []);
  const phrases = rule.kind === 'if_then' ? [...rule.triggerPhrases, ...rule.requiredPhrases] : rule.phrases;
  if (phrases.some(phrase => !normalizeText(phrase))) {
    return { status: null, message: 'Fill in the blank to run the rule.', marks, checked: [], triggers: [] };
  }

  const findings = checkRule(rule, RULE_TURNS);
  const checked = checkedTurns(rule, RULE_TURNS);
  const triggers = rule.kind !== 'if_then' ? [] : RULE_TURNS.flatMap((turn, index) => turn.role === 'customer'
    && sentences(turn.text).some(sentence => rule.triggerPhrases.some(phrase => phraseIn(sentence, phrase))) ? [index] : []);

  for (const finding of findings) {
    for (const { turn, quote } of finding.evidence) {
      const from = CALL.turns[turn].text.indexOf(quote);
      if (from >= 0) marks[turn].push({ from, to: from + quote.length, status: finding.status });
    }
  }

  // Green marks on the words that satisfied a must-say or if-then rule.
  const satisfying: number[] = [];
  if (rule.kind !== 'must_not_say' && !(rule.kind === 'must_say' && findings.length)) {
    const wanted = rule.kind === 'must_say' ? rule.phrases : rule.requiredPhrases;
    for (const index of checked) {
      for (const phrase of wanted) {
        const range = matchedRange(CALL.turns[index].text, phrase);
        if (!range) continue;
        marks[index].push({ from: range[0], to: range[1], status: 'clear' });
        satisfying.push(index);
      }
    }
  }

  const result = (status: Outcome, message: string): LabResult => ({ status, message, marks, checked, triggers });
  const turnsOf = (list: typeof findings) => list.flatMap(finding => finding.evidence.map(item => item.turn));
  const confirmed = findings.filter(finding => finding.status === 'confirmed');

  if (rule.kind === 'must_not_say') {
    if (!findings.length) return result('clear', 'The agent never says this.');
    const unsure = findings.filter(finding => finding.status === 'needs_review');
    if (!confirmed.length) return result('needs_review', 'The words are there, but the sentence sounds negated or quoted. A person should check.');
    const also = unsure.length ? ` A sentence in ${turnList(turnsOf(unsure))} sounds negated or quoted, so a person should check it.` : '';
    return result('confirmed', `The agent says it in ${turnList(turnsOf(confirmed))}.${also}`);
  }

  if (rule.kind === 'must_say') {
    if (!findings.length) return result('clear', `The agent says it in ${turnList(satisfying)}.`);
    if (findings[0].missing.includes('agent_turns')) return result('needs_review', TOO_FEW);
    return result('needs_review', `It isn’t in the first ${agentTurns(rule.withinAgentTurns ?? 1)}. A transcript can’t prove something was never said, so a person should check.`);
  }

  if (!triggers.length) return result('clear', 'The caller never says this, so the rule doesn’t apply.');
  if (!findings.length) return result('clear', `The caller says it in ${turnList(triggers)} and the agent answers with your words.`);
  const unanswered = findings.filter(finding => !finding.missing.includes('agent_turns'));
  if (!unanswered.length) return result('needs_review', TOO_FEW);
  const count = rule.withinAgentTurns;
  const next = count === 1 ? 'next turn doesn’t' : `next ${count} turns don’t`;
  return result('needs_review', `The caller says it in ${turnList(turnsOf(unanswered))}, and the agent’s ${next} answer with your words. A person should check.`);
}
