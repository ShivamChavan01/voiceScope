import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { checkedTurns, checkRule } from '../src/lib/rule-check.ts';

// Outcomes recorded from core/template_rules.py. tests/test_landing_call.py checks
// the same file against Python, so a change on either side fails here or there.
const cases = JSON.parse(await readFile(new URL('./fixtures/rule-parity.json', import.meta.url), 'utf8'));

const browserRule = ({ kind, config }) => kind === 'if_then'
  ? { kind, triggerPhrases: config.trigger_phrases, requiredPhrases: config.required_phrases, withinAgentTurns: config.within_agent_turns }
  : kind === 'must_say' ? { kind, phrases: config.phrases, withinAgentTurns: config.within_agent_turns } : { kind, phrases: config.phrases };

for (const item of cases) {
  test(`browser rule matches the engine: ${item.name}`, () => {
    assert.deepEqual(checkRule(browserRule(item.rule), item.turns), item.expected);
  });
}

test('checked turns follow the rule window', () => {
  const turns = ['agent', 'customer', 'agent', 'customer', 'agent'].map((role, index) => ({ role, text: index === 1 ? 'A real person, please.' : 'Ok.' }));
  assert.deepEqual(checkedTurns({ kind: 'must_say', phrases: ['x'], withinAgentTurns: 2 }, turns), [0, 2]);
  assert.deepEqual(checkedTurns({ kind: 'must_not_say', phrases: ['x'] }, turns), [0, 2, 4]);
  assert.deepEqual(checkedTurns({ kind: 'if_then', triggerPhrases: ['real person'], requiredPhrases: ['x'], withinAgentTurns: 1 }, turns), [2]);
  assert.deepEqual(checkedTurns({ kind: 'if_then', triggerPhrases: ['refund'], requiredPhrases: ['x'], withinAgentTurns: 1 }, turns), []);
});
