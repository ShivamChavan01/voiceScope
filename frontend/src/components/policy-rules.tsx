'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { FileCheck2, Plus } from 'lucide-react';
import { useReadOnlyDemo } from './demo-access';
import { deletePolicyRule, getPolicyRules, savePolicyRule } from '@/lib/api';
import type { PolicyConfig, PolicyKind, PolicyRule, PolicySeverity } from '@/lib/reliability';

export const AI_JUDGE_HELPER_TEXT =
  'An AI model judges each call against this rule. Every quote it cites is checked against the transcript before a finding can be confirmed. Calls to the AI provider may incur cost.';

export interface PolicyTypeOption {
  kind: PolicyKind;
  label: string;
  description: string;
  template?: string;
}

export const POLICY_TYPE_OPTIONS: PolicyTypeOption[] = [
  {
    kind: 'no_same_day_refund_guarantee',
    label: 'Forbidden same-day refund guarantee',
    template: 'Agents must never guarantee same-day refunds.',
    description: 'Matches explicit prohibited guarantees. Estimates and missing refund results do not establish this violation.',
  },
  {
    kind: 'honor_escalation_request',
    label: 'Honor a request for human escalation',
    template: 'If a customer requests a supervisor, agents must honor the request immediately.',
    description: 'Matches an explicit caller request followed by an explicit refusal. An absent transfer log is not proof of refusal.',
  },
  {
    kind: 'must_say',
    label: 'Agent must say…',
    description: 'Checks that an agent says at least one required phrase, optionally within the first N agent turns.',
  },
  {
    kind: 'must_not_say',
    label: 'Agent must never say…',
    description: 'Flags sentences where an agent uses any configured prohibited phrase.',
  },
  {
    kind: 'if_then',
    label: 'If caller says… agent must reply…',
    description: 'Checks that after a caller trigger phrase, an agent uses a required reply phrase within the configured turn window.',
  },
  {
    kind: 'ai_judge',
    label: 'Plain-English rule (AI-judged)',
    description: 'Evaluates calls against plain-English policy instructions and verifies cited quotes against the transcript.',
  },
];

export interface PolicyDraft {
  id: string;
  title: string;
  kind: PolicyKind;
  text: string;
  enabled: boolean;
  severity: PolicySeverity;
  phrasesText: string;
  withinAgentTurns: string;
  triggerPhrasesText: string;
  requiredPhrasesText: string;
}

export function isLegacyKind(kind: PolicyKind): boolean {
  return kind === 'no_same_day_refund_guarantee' || kind === 'honor_escalation_request';
}

export function isPhraseKind(kind: PolicyKind): boolean {
  return kind === 'must_say' || kind === 'must_not_say' || kind === 'if_then';
}

export function policyKindLabel(kind: PolicyKind): string {
  return POLICY_TYPE_OPTIONS.find(option => option.kind === kind)?.label || kind;
}

export function parsePhraseLines(value: string): string[] {
  return value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
}

export function createPolicyDraft(kind: PolicyKind = 'no_same_day_refund_guarantee'): PolicyDraft {
  const option = POLICY_TYPE_OPTIONS.find(item => item.kind === kind);
  return {
    id: '',
    title: '',
    kind,
    text: option?.template ?? '',
    enabled: true,
    severity: 'high',
    phrasesText: '',
    withinAgentTurns: kind === 'if_then' ? '2' : '',
    triggerPhrasesText: '',
    requiredPhrasesText: '',
  };
}

export function ruleToDraft(rule: PolicyRule): PolicyDraft {
  const within = rule.config?.within_agent_turns;
  return {
    id: rule.id,
    title: rule.title,
    kind: rule.kind,
    text: rule.text,
    enabled: rule.enabled,
    severity: rule.severity ?? 'high',
    phrasesText: (rule.config?.phrases ?? []).join('\n'),
    withinAgentTurns: rule.kind === 'if_then' ? String(within ?? 2) : within != null ? String(within) : '',
    triggerPhrasesText: (rule.config?.trigger_phrases ?? []).join('\n'),
    requiredPhrasesText: (rule.config?.required_phrases ?? []).join('\n'),
  };
}

function parseTurnWindow(raw: string, fallback: number | null): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (!/^-?\d+$/.test(trimmed)) throw new Error('Agent turn window must be a whole number.');
  return Number(trimmed);
}

function formatPhraseList(phrases: string[], fallback: string): string {
  return phrases.length ? phrases.map(phrase => `"${phrase}"`).join(' or ') : fallback;
}

function describePhraseRule(kind: 'must_say' | 'must_not_say' | 'if_then', config: PolicyConfig, title: string): string {
  let summary: string;
  if (kind === 'must_say') {
    const phrases = config.phrases ?? [];
    const window = config.within_agent_turns;
    summary = phrases.length
      ? `Agent must say ${formatPhraseList(phrases, '')}${window != null ? ` within first ${window} agent ${window === 1 ? 'turn' : 'turns'}` : ''}.`
      : title.trim() || 'Agent must say configured phrase.';
  } else if (kind === 'must_not_say') {
    const phrases = config.phrases ?? [];
    summary = phrases.length
      ? `Agent must never say ${formatPhraseList(phrases, '')}.`
      : title.trim() || 'Agent must never say configured phrase.';
  } else {
    const triggers = config.trigger_phrases ?? [];
    const required = config.required_phrases ?? [];
    const window = config.within_agent_turns ?? 2;
    summary = triggers.length || required.length
      ? `If caller says ${formatPhraseList(triggers, '(trigger)')}, agent must reply ${formatPhraseList(required, '(reply)')} within ${window} agent ${window === 1 ? 'turn' : 'turns'}.`
      : title.trim() || 'If caller says trigger, agent must reply.';
  }
  return summary.length > 5000 ? `${summary.slice(0, 4997)}...` : summary;
}

export function draftToPayload(draft: PolicyDraft, createId: () => string = () => crypto.randomUUID()): Omit<PolicyRule, 'version'> {
  const id = draft.id.trim() || createId();
  const title = draft.title.trim();
  const severity: PolicySeverity = draft.severity === 'medium' ? 'medium' : 'high';
  if (draft.kind === 'must_say') {
    const config: PolicyConfig = {
      phrases: parsePhraseLines(draft.phrasesText),
      within_agent_turns: parseTurnWindow(draft.withinAgentTurns, null),
    };
    const text = draft.text.trim() || describePhraseRule('must_say', config, title);
    return { id, title, kind: draft.kind, text, enabled: draft.enabled, config, severity };
  }
  if (draft.kind === 'must_not_say') {
    const config: PolicyConfig = { phrases: parsePhraseLines(draft.phrasesText) };
    const text = draft.text.trim() || describePhraseRule('must_not_say', config, title);
    return { id, title, kind: draft.kind, text, enabled: draft.enabled, config, severity };
  }
  if (draft.kind === 'if_then') {
    const config: PolicyConfig = {
      trigger_phrases: parsePhraseLines(draft.triggerPhrasesText),
      required_phrases: parsePhraseLines(draft.requiredPhrasesText),
      within_agent_turns: parseTurnWindow(draft.withinAgentTurns, 2) ?? 2,
    };
    const text = draft.text.trim() || describePhraseRule('if_then', config, title);
    return { id, title, kind: draft.kind, text, enabled: draft.enabled, config, severity };
  }
  if (draft.kind === 'ai_judge') {
    return { id, title, kind: draft.kind, text: draft.text.trim(), enabled: draft.enabled, config: {}, severity };
  }
  return { id, title, kind: draft.kind, text: draft.text.trim(), enabled: draft.enabled, config: {}, severity: 'high' };
}

function PhraseChipGroup({ label, phrases }: { label: string; phrases: string[] }) {
  if (!phrases.length) return null;
  return (
    <div className="policy-phrases">
      <span>{label}</span>
      <ul className="policy-phrase-list">
        {phrases.map((phrase, index) => <li className="policy-phrase-chip" key={`${phrase}-${index}`}>{phrase}</li>)}
      </ul>
    </div>
  );
}

function RuleConfigSummary({ rule }: { rule: PolicyRule }) {
  if (!isPhraseKind(rule.kind) || !rule.config) return null;
  if (rule.kind === 'must_say') {
    return (
      <>
        <PhraseChipGroup label="Required phrases" phrases={rule.config.phrases ?? []} />
        {rule.config.within_agent_turns != null && (
          <p className="policy-phrase-window">Within first {rule.config.within_agent_turns} agent {rule.config.within_agent_turns === 1 ? 'turn' : 'turns'}</p>
        )}
      </>
    );
  }
  if (rule.kind === 'must_not_say') {
    return <PhraseChipGroup label="Prohibited phrases" phrases={rule.config.phrases ?? []} />;
  }
  const window = rule.config.within_agent_turns ?? 2;
  return (
    <>
      <PhraseChipGroup label="If caller says" phrases={rule.config.trigger_phrases ?? []} />
      <PhraseChipGroup label="Agent must reply" phrases={rule.config.required_phrases ?? []} />
      <p className="policy-phrase-window">Within {window} agent {window === 1 ? 'turn' : 'turns'}</p>
    </>
  );
}

export function PolicyRuleForm({
  draft,
  saving,
  onChange,
  onSubmit,
  onCancel,
}: {
  draft: PolicyDraft;
  saving: boolean;
  onChange: (next: PolicyDraft) => void;
  onSubmit: (event: FormEvent) => void;
  onCancel: () => void;
}) {
  const option = POLICY_TYPE_OPTIONS.find(item => item.kind === draft.kind);
  const handleKindChange = (nextKind: PolicyKind) => {
    const nextOption = POLICY_TYPE_OPTIONS.find(item => item.kind === nextKind);
    if (!nextOption) return;
    onChange({
      ...draft,
      kind: nextOption.kind,
      text: nextOption.template ?? (draft.kind === nextOption.kind ? draft.text : ''),
      withinAgentTurns: nextOption.kind === 'if_then' ? '2' : '',
    });
  };
  const severitySelect = (
    <label>
      Severity
      <select
        aria-label="Severity"
        className="f-input"
        value={draft.severity}
        onChange={event => onChange({ ...draft, severity: event.target.value === 'medium' ? 'medium' : 'high' })}
      >
        <option value="high">High</option>
        <option value="medium">Medium</option>
      </select>
    </label>
  );

  return (
    <form className="review-policy-form" onSubmit={onSubmit}>
      <h3>{draft.id ? 'Edit supported policy' : 'Add a company policy'}</h3>
      <label>
        Policy title
        <input
          aria-label="Policy title"
          required
          className="f-input"
          value={draft.title}
          onChange={event => onChange({ ...draft, title: event.target.value })}
          placeholder="e.g. Refund timing restrictions"
        />
      </label>
      <label>
        Rule type
        <select
          aria-label="Rule type"
          className="f-input"
          value={draft.kind}
          onChange={event => handleKindChange(event.target.value as PolicyKind)}
        >
          {POLICY_TYPE_OPTIONS.map(item => <option key={item.kind} value={item.kind}>{item.label}</option>)}
        </select>
      </label>
      <p className="review-description">{option?.description}</p>

      {isLegacyKind(draft.kind) && (
        <label>
          Actual company policy
          <textarea
            aria-label="Actual company policy"
            required
            className="f-input"
            rows={4}
            value={draft.text}
            onChange={event => onChange({ ...draft, text: event.target.value })}
          />
        </label>
      )}

      {draft.kind === 'must_say' && (
        <>
          <label>
            Required phrases (one per line)
            <textarea
              aria-label="Required phrases"
              required
              className="f-input"
              rows={4}
              value={draft.phrasesText}
              onChange={event => onChange({ ...draft, text: '', phrasesText: event.target.value })}
              placeholder="e.g. this call is recorded"
            />
          </label>
          <div className="review-policy-grid">
            <label>
              Within first N agent turns (optional, 1–50)
              <input
                aria-label="Within agent turns"
                className="f-input"
                type="number"
                min={1}
                max={50}
                step={1}
                value={draft.withinAgentTurns}
                onChange={event => onChange({ ...draft, text: '', withinAgentTurns: event.target.value })}
                placeholder="Any agent turn"
              />
            </label>
            {severitySelect}
          </div>
        </>
      )}

      {draft.kind === 'must_not_say' && (
        <>
          <label>
            Prohibited phrases (one per line)
            <textarea
              aria-label="Prohibited phrases"
              required
              className="f-input"
              rows={4}
              value={draft.phrasesText}
              onChange={event => onChange({ ...draft, text: '', phrasesText: event.target.value })}
              placeholder="e.g. 100% guaranteed"
            />
          </label>
          {severitySelect}
        </>
      )}

      {draft.kind === 'if_then' && (
        <>
          <label>
            Caller trigger phrases (one per line)
            <textarea
              aria-label="Caller trigger phrases"
              required
              className="f-input"
              rows={3}
              value={draft.triggerPhrasesText}
              onChange={event => onChange({ ...draft, text: '', triggerPhrasesText: event.target.value })}
              placeholder="e.g. cancel my order"
            />
          </label>
          <label>
            Required agent reply phrases (one per line)
            <textarea
              aria-label="Required agent reply phrases"
              required
              className="f-input"
              rows={3}
              value={draft.requiredPhrasesText}
              onChange={event => onChange({ ...draft, text: '', requiredPhrasesText: event.target.value })}
              placeholder="e.g. confirm cancellation"
            />
          </label>
          <div className="review-policy-grid">
            <label>
              Agent reply window (turns, 1–10)
              <input
                aria-label="Agent reply window"
                required
                className="f-input"
                type="number"
                min={1}
                max={10}
                step={1}
                value={draft.withinAgentTurns}
                onChange={event => onChange({ ...draft, text: '', withinAgentTurns: event.target.value })}
              />
            </label>
            {severitySelect}
          </div>
        </>
      )}

      {draft.kind === 'ai_judge' && (
        <>
          <label>
            Rule text
            <textarea
              aria-label="Rule text"
              required
              className="f-input"
              rows={4}
              value={draft.text}
              onChange={event => onChange({ ...draft, text: event.target.value })}
              placeholder="Describe the policy rule in plain English..."
            />
          </label>
          <p className="review-note">{AI_JUDGE_HELPER_TEXT}</p>
          {severitySelect}
        </>
      )}

      <label className="review-checkbox">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={event => onChange({ ...draft, enabled: event.target.checked })}
        />
        Enable this check for future calls
      </label>
      <div className="review-form-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save company policy'}</button>
        <button type="button" className="btn btn-ghost" disabled={saving} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export function PolicyRulesPanel({
  initialRules,
  initialDraft = null,
  initialError = null,
}: {
  initialRules?: PolicyRule[];
  initialDraft?: PolicyDraft | null;
  initialError?: string | null;
} = {}) {
  const readOnly = useReadOnlyDemo();
  const [rules, setRules] = useState<PolicyRule[]>(initialRules ?? []);
  const [loading, setLoading] = useState(initialRules === undefined);
  const [error, setError] = useState<string | null>(initialError);
  const [draft, setDraft] = useState<PolicyDraft | null>(initialDraft);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRules(await getPolicyRules());
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Policies could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialRules !== undefined) return;
    let active = true;
    getPolicyRules()
      .then(items => { if (active) setRules(items); })
      .catch(failure => { if (active) setError(failure instanceof Error ? failure.message : 'Policies could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [initialRules]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      await savePolicyRule(draftToPayload(draft));
      setDraft(null);
      await reload();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Policy could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (rule: PolicyRule) => {
    setBusyId(rule.id);
    setError(null);
    try {
      await savePolicyRule({
        id: rule.id,
        title: rule.title,
        kind: rule.kind,
        text: rule.text,
        enabled: !rule.enabled,
        config: rule.config ?? {},
        severity: rule.severity ?? 'high',
      });
      await reload();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Policy could not be updated.');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (rule: PolicyRule) => {
    if (!window.confirm(`Remove policy “${rule.title}”? Historical finding snapshots are retained.`)) return;
    setBusyId(rule.id);
    setError(null);
    try {
      await deletePolicyRule(rule.id);
      await reload();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Policy could not be removed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="review-stack">
      <div className="review-section-heading">
        <div>
          <h2>Supported policy checks</h2>
          <p className="review-description">
            {readOnly ? 'Fictional rules used by the fixed synthetic scenarios.' : 'Activate a rule only when it reflects your company’s actual policy.'}
          </p>
        </div>
        {!readOnly && (
          <button className="btn btn-primary" onClick={() => { setError(null); setDraft(createPolicyDraft()); }}>
            <Plus size={15} />Add policy
          </button>
        )}
      </div>
      {!readOnly && (
        <div className="review-note">
          No fictional policy is applied automatically. Reference knowledge remains available separately. Changes apply to future evaluations; stored findings retain the policy text and version used at evaluation time.
        </div>
      )}
      {readOnly && <p className="review-note">Read-only fictional demo policies. Changes are disabled.</p>}
      {error && (
        <div className="review-error" role="alert">
          <p>{error}</p>
          {!draft && <button className="btn btn-ghost" onClick={() => void reload()}>Retry loading policies</button>}
        </div>
      )}
      {!readOnly && draft && (
        <PolicyRuleForm
          draft={draft}
          saving={saving}
          onChange={setDraft}
          onSubmit={save}
          onCancel={() => { setDraft(null); setError(null); }}
        />
      )}
      {loading ? (
        <div className="review-empty" role="status">Loading supported policies…</div>
      ) : !rules.length && !error ? (
        <section className="review-empty">
          <FileCheck2 size={30} />
          <h3>No company policies configured</h3>
          <p>Calls can still be transcribed. Policy assessment will report insufficient evidence until you explicitly activate a supported company rule.</p>
          {!readOnly && (
            <button className="btn btn-ghost" onClick={() => { setError(null); setDraft(createPolicyDraft()); }}>
              Configure your first policy
            </button>
          )}
        </section>
      ) : (
        <div className="review-policy-list">
          {rules.map(rule => (
            <article className="review-policy-item" key={rule.id}>
              <div className="review-section-heading">
                <h3>{rule.title}</h3>
                <span className={`source-label ${rule.enabled ? '' : 'source-synthetic'}`}>
                  {rule.enabled ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              <p>{rule.text}</p>
              <RuleConfigSummary rule={rule} />
              <span className="policy-version">
                {policyKindLabel(rule.kind)}
                {!isLegacyKind(rule.kind) ? ` · ${rule.severity ?? 'high'} severity` : ''}
                {' · '}Version {rule.version.slice(0, 12)}
              </span>
              {!readOnly && (
                <div className="review-form-actions">
                  <button
                    className="btn btn-ghost"
                    disabled={busyId === rule.id}
                    onClick={() => { setError(null); setDraft(ruleToDraft(rule)); }}
                  >
                    Edit
                  </button>
                  <button
                    className="btn btn-ghost"
                    disabled={busyId === rule.id}
                    onClick={() => void toggle(rule)}
                  >
                    {rule.enabled ? 'Disable' : 'Enable'}
                  </button>
                  <button
                    className="review-delete-text"
                    disabled={busyId === rule.id}
                    onClick={() => void remove(rule)}
                  >
                    Remove
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
