// Browser port of the phrase rules in core/template_rules.py, used by the landing
// page so visitors can run a rule without a server. Same rules, same outcomes:
// tests/rule-check.test.mjs replays cases recorded from the Python engine.
import { phraseIn, straightenQuotes } from './quote-check.ts';

export type Role = 'agent' | 'customer' | 'unknown';
export type RuleTurn = { role: Role; text: string };
export type PhraseRule =
  | { kind: 'must_say'; phrases: string[]; withinAgentTurns: number | null }
  | { kind: 'must_not_say'; phrases: string[] }
  | { kind: 'if_then'; triggerPhrases: string[]; requiredPhrases: string[]; withinAgentTurns: number };
export type RuleFinding = {
  category: 'policy_violation' | 'insufficient_evidence';
  status: 'confirmed' | 'needs_review';
  evidence: { turn: number; quote: string }[];
  // Why a finding is not confirmed: 'absence_unprovable', 'agent_turns', 'statement_intent' or 'confirmed_speaker_roles'.
  missing: string[];
};

const SENTENCE = /[^.!?\n]+(?:[.!?]+|(?=\n?$))/g;
const NEGATED_OR_REPORTED = /(?<![\p{L}\p{N}_])(?:not|never|cannot|can't|don't|doesn't|won't|wouldn't|no one|nobody|if|unless|might|could|would|example|quoted?|said|says|told)(?![\p{L}\p{N}_])/iu;
const QUOTED = /(?:^|\s)["“”]|(?:^|\s)'[^']+'/;

export function sentences(text: string): string[] {
  return [...text.matchAll(SENTENCE)].map(match => match[0].trim()).filter(Boolean);
}

const says = (text: string, phrases: string[]) => phrases.some(phrase => phraseIn(text, phrase));

function violation(turns: RuleTurn[], evidence: RuleFinding['evidence'], missing: string[] = []): RuleFinding {
  const reasons = evidence.every(item => turns[item.turn].role !== 'unknown') ? missing : [...missing, 'confirmed_speaker_roles'];
  return { category: 'policy_violation', status: reasons.length ? 'needs_review' : 'confirmed', evidence, missing: reasons };
}

const tooFewTurns = (evidence: RuleFinding['evidence']): RuleFinding =>
  ({ category: 'insufficient_evidence', status: 'needs_review', evidence, missing: ['agent_turns'] });

/** The agent turns a rule looks at. The page outlines these in the transcript. */
export function checkedTurns(rule: PhraseRule, turns: RuleTurn[]): number[] {
  const agents = turns.flatMap((turn, index) => turn.role === 'agent' ? [index] : []);
  if (rule.kind === 'must_say') return rule.withinAgentTurns === null ? agents : agents.slice(0, rule.withinAgentTurns);
  if (rule.kind === 'must_not_say') return turns.flatMap((turn, index) => turn.role === 'customer' ? [] : [index]);
  const windows = turns.flatMap((turn, index) => turn.role === 'customer' && sentences(turn.text).some(sentence => says(sentence, rule.triggerPhrases))
    ? agents.filter(agent => agent > index).slice(0, rule.withinAgentTurns) : []);
  return [...new Set(windows)].sort((a, b) => a - b);
}

export function checkRule(rule: PhraseRule, turns: RuleTurn[]): RuleFinding[] {
  if (rule.kind === 'must_say') {
    const agents = turns.flatMap((turn, index) => turn.role === 'agent' ? [index] : []);
    const checked = checkedTurns(rule, turns);
    if (checked.some(index => says(turns[index].text, rule.phrases))) return [];
    if (!agents.length || (rule.withinAgentTurns !== null && agents.length < rule.withinAgentTurns)) {
      return [tooFewTurns(checked.map(turn => ({ turn, quote: turns[turn].text })))];
    }
    return [violation(turns, [], ['absence_unprovable'])];
  }
  if (rule.kind === 'must_not_say') {
    return turns.flatMap((turn, index) => turn.role === 'customer' ? [] : sentences(turn.text)
      .filter(sentence => says(sentence, rule.phrases))
      .map(sentence => {
        const straight = straightenQuotes(sentence);
        const uncertain = NEGATED_OR_REPORTED.test(straight) || QUOTED.test(straight);
        return violation(turns, [{ turn: index, quote: sentence }], uncertain ? ['statement_intent'] : []);
      }));
  }
  return turns.flatMap((turn, index) => turn.role !== 'customer' ? [] : sentences(turn.text)
    .filter(sentence => says(sentence, rule.triggerPhrases))
    .flatMap(sentence => {
      const evidence = [{ turn: index, quote: sentence }];
      const replies = turns.flatMap((reply, at) => at > index && reply.role === 'agent' ? [reply.text] : []).slice(0, rule.withinAgentTurns);
      if (replies.some(reply => says(reply, rule.requiredPhrases))) return [];
      return [replies.length < rule.withinAgentTurns ? tooFewTurns(evidence) : violation(turns, evidence, ['absence_unprovable'])];
    }));
}
