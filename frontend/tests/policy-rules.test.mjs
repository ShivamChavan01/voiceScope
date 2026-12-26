import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const source = await readFile(new URL('../src/components/policy-rules.tsx', import.meta.url), 'utf8');
let js = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext } }).outputText;
const api = `data:text/javascript,${encodeURIComponent('export async function getPolicyRules(){return []}; export async function savePolicyRule(){}; export async function deletePolicyRule(){}')}`;
const demo = `data:text/javascript,${encodeURIComponent('let ro=false; export function setReadOnly(v){ro=v} export function useReadOnlyDemo(){return ro}')}`;
for (const [from, to] of Object.entries({
  'react': import.meta.resolve('react'),
  'react/jsx-runtime': import.meta.resolve('react/jsx-runtime'),
  'lucide-react': import.meta.resolve('lucide-react'),
  './demo-access': demo,
  '../lib/call-navigation': new URL('../src/lib/call-navigation.ts', import.meta.url).href,
  '@/lib/api': api,
  '@/lib/reliability': new URL('../src/lib/reliability.ts', import.meta.url).href,
})) {
  js = js.replaceAll(`'${from}'`, JSON.stringify(to)).replaceAll(`"${from}"`, JSON.stringify(to));
}

const { setReadOnly } = await import(demo);
const mod = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const {
  AI_JUDGE_HELPER_TEXT,
  POLICY_TYPE_OPTIONS,
  PolicyRuleForm,
  PolicyRulesPanel,
  createPolicyDraft,
  draftToPayload,
  ruleToDraft,
} = mod;

test('editor renders all six rule types', () => {
  const html = renderToStaticMarkup(createElement(PolicyRuleForm, {
    draft: createPolicyDraft(),
    saving: false,
    onChange() {},
    onSubmit(event) { event.preventDefault(); },
    onCancel() {},
  }));
  for (const label of [
    'Agent must say…',
    'Agent must never say…',
    'If caller says… agent must reply…',
    'Plain-English rule (AI-judged)',
    'Forbidden same-day refund guarantee',
    'Honor a request for human escalation',
  ]) {
    assert.ok(html.includes(label), label);
  }
  assert.equal(POLICY_TYPE_OPTIONS.length, 6);
});

test('editor shows per-type fields, window inputs, severity select, and AI helper copy', () => {
  const noop = () => {};
  const mustSayHtml = renderToStaticMarkup(createElement(PolicyRuleForm, {
    draft: createPolicyDraft('must_say'),
    saving: false,
    onChange: noop,
    onSubmit: noop,
    onCancel: noop,
  }));
  assert.match(mustSayHtml, /Required phrases/);
  assert.match(mustSayHtml, /min="1" max="50"/);
  assert.match(mustSayHtml, /Severity/);

  const mustNotSayHtml = renderToStaticMarkup(createElement(PolicyRuleForm, {
    draft: createPolicyDraft('must_not_say'),
    saving: false,
    onChange: noop,
    onSubmit: noop,
    onCancel: noop,
  }));
  assert.match(mustNotSayHtml, /Prohibited phrases/);
  assert.match(mustNotSayHtml, /Severity/);
  assert.doesNotMatch(mustNotSayHtml, /Within first|Agent reply window/);

  const ifThenHtml = renderToStaticMarkup(createElement(PolicyRuleForm, {
    draft: createPolicyDraft('if_then'),
    saving: false,
    onChange: noop,
    onSubmit: noop,
    onCancel: noop,
  }));
  assert.match(ifThenHtml, /Caller trigger phrases/);
  assert.match(ifThenHtml, /Required agent reply phrases/);
  assert.match(ifThenHtml, /min="1" max="10"[^>]*value="2"/);
  assert.match(ifThenHtml, /Severity/);

  const aiHtml = renderToStaticMarkup(createElement(PolicyRuleForm, {
    draft: createPolicyDraft('ai_judge'),
    saving: false,
    onChange: noop,
    onSubmit: noop,
    onCancel: noop,
  }));
  assert.ok(aiHtml.includes('An AI model judges each call against this rule. Every quote it cites is checked against the transcript before a finding can be confirmed. Calls to the AI provider may incur cost.'));
  assert.equal(AI_JUDGE_HELPER_TEXT, 'An AI model judges each call against this rule. Every quote it cites is checked against the transcript before a finding can be confirmed. Calls to the AI provider may incur cost.');
  assert.match(aiHtml, /Severity/);

  const legacyHtml = renderToStaticMarkup(createElement(PolicyRuleForm, {
    draft: createPolicyDraft('no_same_day_refund_guarantee'),
    saving: false,
    onChange: noop,
    onSubmit: noop,
    onCancel: noop,
  }));
  assert.match(legacyHtml, /Agents must never guarantee same-day refunds\./);
  assert.doesNotMatch(legacyHtml, /Severity/);
});

test('draftToPayload drops empty phrase lines and trims', () => {
  const mustSay = draftToPayload({
    ...createPolicyDraft('must_say'),
    id: 'disclosure',
    title: 'Recording disclosure',
    severity: 'medium',
    phrasesText: '  this call is recorded  \n\n   \n  recorded for quality \r\n',
    withinAgentTurns: ' 3 ',
  });
  assert.deepEqual(mustSay.config, { phrases: ['this call is recorded', 'recorded for quality'], within_agent_turns: 3 });
  assert.equal(mustSay.severity, 'medium');
  assert.ok(mustSay.text.length > 0);

  const mustSayNoWindow = draftToPayload({
    ...createPolicyDraft('must_say'),
    id: 'disclosure-any',
    title: 'Disclosure anytime',
    phrasesText: '\n  hello there  \n  ',
    withinAgentTurns: '',
  });
  assert.deepEqual(mustSayNoWindow.config, { phrases: ['hello there'], within_agent_turns: null });

  const mustNotSay = draftToPayload({
    ...createPolicyDraft('must_not_say'),
    id: 'no-guarantee',
    title: 'No guarantees',
    phrasesText: '  100% guaranteed \n\n  zero risk\n ',
  });
  assert.deepEqual(mustNotSay.config, { phrases: ['100% guaranteed', 'zero risk'] });

  const ifThen = draftToPayload({
    ...createPolicyDraft('if_then'),
    id: 'cancel-flow',
    title: 'Cancellation reply',
    triggerPhrasesText: '  cancel my order  \n\n',
    requiredPhrasesText: '\n  confirm cancellation  \n  email confirmation \n',
    withinAgentTurns: '',
  });
  assert.deepEqual(ifThen.config, {
    trigger_phrases: ['cancel my order'],
    required_phrases: ['confirm cancellation', 'email confirmation'],
    within_agent_turns: 2,
  });

  const aiJudge = draftToPayload({
    ...createPolicyDraft('ai_judge'),
    id: 'verify-id',
    title: 'Verify caller ID',
    text: '  Agent must verify caller identity.  ',
    severity: 'medium',
  });
  assert.deepEqual(aiJudge.config, {});
  assert.equal(aiJudge.text, 'Agent must verify caller identity.');
  assert.equal(aiJudge.severity, 'medium');
});

test('ruleToDraft pre-fills config and severity for editing', () => {
  const edited = ruleToDraft({
    id: 'if-then-1',
    title: 'Cancel confirmation',
    kind: 'if_then',
    text: 'Confirm cancellations.',
    enabled: false,
    version: 'v1',
    severity: 'medium',
    config: { trigger_phrases: ['cancel', 'close account'], required_phrases: ['confirmed'], within_agent_turns: 4 },
  });
  assert.equal(edited.triggerPhrasesText, 'cancel\nclose account');
  assert.equal(edited.requiredPhrasesText, 'confirmed');
  assert.equal(edited.withinAgentTurns, '4');
  assert.equal(edited.severity, 'medium');
  assert.equal(edited.enabled, false);
});

test('rule list shows type label and phrases, and preserves read-only demo behavior and 422 error display', () => {
  const rules = [
    {
      id: 'r1',
      title: 'Greeting rule',
      kind: 'must_say',
      text: 'Agents must say hello.',
      enabled: true,
      version: 'abcdef1234567890',
      severity: 'medium',
      config: { phrases: ['hello there', 'how can I help'], within_agent_turns: 2 },
    },
    {
      id: 'r2',
      title: 'Cancel rule',
      kind: 'if_then',
      text: 'Confirm cancellations.',
      enabled: true,
      version: '1234567890abcdef',
      severity: 'high',
      config: { trigger_phrases: ['cancel order'], required_phrases: ['order cancelled'], within_agent_turns: 2 },
    },
  ];
  const html = renderToStaticMarkup(createElement(PolicyRulesPanel, {
    initialRules: rules,
    initialError: 'At most 10 AI-judged rules can be enabled',
    initialDraft: createPolicyDraft('ai_judge'),
  }));
  for (const text of [
    'Agent must say…',
    'hello there',
    'how can I help',
    'If caller says… agent must reply…',
    'cancel order',
    'order cancelled',
    'At most 10 AI-judged rules can be enabled',
    'Add policy',
  ]) {
    assert.ok(html.includes(text), text);
  }

  try {
    setReadOnly(true);
    const readOnlyHtml = renderToStaticMarkup(createElement(PolicyRulesPanel, {
      initialRules: rules,
      initialDraft: createPolicyDraft('ai_judge'),
    }));
    assert.doesNotMatch(readOnlyHtml, /Add policy|Save company policy|>Edit<|>Disable<|>Remove</);
  } finally {
    setReadOnly(false);
  }
});
