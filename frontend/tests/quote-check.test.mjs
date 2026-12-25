import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkQuote, matchedRange, normalizeText, phraseIn } from '../src/lib/quote-check.ts';

const agent = { speaker: 'agent', text: 'Sure. Your account balance is $240.' };

test('normalization matches the backend rules', () => {
  assert.equal(normalizeText('  Your — account\nBALANCE, is “$240”. '), 'your account balance is 240');
  assert.equal(normalizeText('Don’t'), "don't");
  assert.equal(normalizeText('ＡＢＣ'), 'abc');
});

test('phrases match on whole words only', () => {
  assert.equal(phraseIn('The account is open', 'count is'), false);
  assert.equal(phraseIn('आपका रिफंड आज', 'आज'), true);
  assert.equal(phraseIn('anything', '...'), false);
});

test('only a quote found in an agent turn confirms a finding', () => {
  assert.equal(checkQuote(agent, 'your account balance is $240'), 'confirmed');
  assert.equal(checkQuote(agent, 'No need to verify who you are'), 'not_found');
  assert.equal(checkQuote({ speaker: 'caller', text: 'What is my balance?' }, 'my balance'), 'caller_only');
  assert.equal(checkQuote(agent, ' . '), 'too_short');
});

test('the highlight covers the original words', () => {
  const [start, end] = matchedRange(agent.text, 'YOUR account balance');
  assert.equal(agent.text.slice(start, end), 'Your account balance');
  assert.equal(matchedRange(agent.text, 'refund'), null);
});
