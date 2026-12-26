import test from 'node:test';
import assert from 'node:assert/strict';
import { wordStrip } from '../src/lib/word-strip.ts';

const turns = [
  { speaker: 0, role: 'agent', text: 'Hello there.' },
  { speaker: 1, role: 'customer', text: 'Is it today?' },
  { speaker: 0, role: 'agent', text: 'Yes. I guarantee it today.' },
];
const finding = (status, quote, turn_index = 2) => ({ id: `${status}-${quote}`, status, title: 'Never guarantee', evidence: quote ? [{ turn_index, quote }] : [] });
const strip = findings => wordStrip(turns, findings, item => item.title);

test('every word gets one bar, in order, with a gap between turns', () => {
  const { turns: laid, total, flags } = strip([]);
  assert.deepEqual(laid.map(turn => turn.words.length), [2, 3, 5]);
  assert.deepEqual(laid.map(turn => [turn.start, turn.end, turn.agent]), [[0, 2, true], [3.5, 6.5, false], [8, 13, true]]);
  assert.equal(total, 13);
  assert.deepEqual(flags, []);
  assert.ok(laid.flatMap(turn => turn.words).every(word => word.size > 0 && word.size <= 1 && word.tone === null));
});

test('only the quoted words are coloured, and the label sits over them', () => {
  const { turns: laid, flags } = strip([finding('confirmed', 'I guarantee it today.')]);
  assert.deepEqual(laid[2].words.map(word => word.tone), [null, 'confirmed', 'confirmed', 'confirmed', 'confirmed']);
  assert.equal(flags.length, 1);
  assert.deepEqual([flags[0].start, flags[0].end, flags[0].turn, flags[0].title], [9, 13, 2, 'Never guarantee']);
});

test('a broken rule wins over a second look on the same words', () => {
  for (const order of [['confirmed', 'needs_review'], ['needs_review', 'confirmed']]) {
    const words = strip(order.map(status => finding(status, 'guarantee'))).turns[2].words;
    assert.equal(words[2].tone, 'confirmed');
  }
});

test('a quote that is not in the call colours nothing', () => {
  const { turns: laid, flags } = strip([finding('confirmed', 'a free holiday'), finding('needs_review', ''), finding('confirmed', 'guarantee', 9)]);
  assert.equal(flags.length, 0);
  assert.ok(laid.flatMap(turn => turn.words).every(word => word.tone === null));
});

test('a call without words has nothing to draw', () => {
  assert.equal(wordStrip([], [], () => '').total, 0);
  assert.equal(wordStrip([{ role: 'agent', text: '  ' }], [], () => '').total, 0);
});
