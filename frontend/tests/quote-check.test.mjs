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

test('a quote cannot drop a sign or decimals, and Hindi vowel signs count', () => {
  assert.equal(phraseIn('The balance is -100 dollars.', 'balance is 100'), false);
  assert.equal(phraseIn('The balance is \u2212$100.', 'balance is 100'), false);
  assert.equal(phraseIn('That costs $1.5 today.', 'costs 1 5'), false);
  assert.equal(phraseIn('That costs 1.5 dollars.', 'costs 1'), false);
  assert.equal(phraseIn('The balance is -100 dollars.', 'balance is -100'), true);
  assert.equal(phraseIn('Call between 100-200.', '200'), true);
  assert.equal(phraseIn('\u092e\u0947\u0930\u093e \u0926\u093f\u0928', '\u0926\u093e\u0928'), false);
  assert.equal(phraseIn('\u0915\u0940', '\u0915'), false);
  assert.equal(phraseIn('\u092e\u0947\u0930\u093e \u0926\u093f\u0928', '\u0926\u093f\u0928'), true);
});
