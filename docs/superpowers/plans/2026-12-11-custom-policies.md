# Custom Policies Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let teams define their own call policies — deterministic template rules and plain-English AI-judged rules — while every finding stays backed by verified transcript quotes.

**Architecture:** `PolicyRule` gains new kinds with a per-kind `config`. Template rules run inside the existing synchronous `evaluate_reliability`. AI rules run in a new async judge step whose quotes are mechanically checked by a grounding module; a new `assess_policies` merges both into one `ReliabilityReport`. The pipeline and Bolna QA ingest call `assess_policies`. A fixture-backed benchmark measures judge accuracy and fabricated-quote rate.

**Tech Stack:** Python 3.11, FastAPI, Pydantic v2, SQLite, pytest; Next.js/React/TypeScript, node:test.

**Spec:** `docs/superpowers/specs/2026-12-11-custom-policies-design.md`

**Model routing (Shivam's request):** Tasks 1, 2, 3, 4, 5, 7 → `sonnet` implementer. Tasks 6, 8, 9, 10 → `haiku` implementer. Reviewers → `sonnet`.

## Global Constraints

- Legacy kinds `no_same_day_refund_guarantee` and `honor_escalation_request` behave exactly as today: same text validation, same `version` hash (`sha256(json.dumps([kind, text]))`), same findings. `tests/test_reliability*.py` and `core/data/reliability_cases.json` results must not change.
- Speaker-role rule (already built, reuse it — do not reimplement): a finding is `confirmed` only when every evidence turn has `role_source == 'transcript_label'` and role in (`agent`, `customer`); otherwise `needs_review` with `confirmed_speaker_roles` in `missing_evidence`. Inferred roles come from `role_source == 'model_inference'`. Route all new policy findings through `_policy_finding` in `core/reliability.py` (extended, not copied).
- Judge and grounding read `transcript_speakers` turns only; never STT reference/aligned text.
- Max 10 enabled `ai_judge` rules. Judge: temperature 0, JSON response format, via `ProviderRegistry.call`.
- No user regex; phrases only. No new dependencies.
- Synthetic demo and CI must never need a provider key.
- `ReliabilityReport.schema_version` stays `'1'`; all new fields optional with defaults.

## Review Focus

- Curly quotes/apostrophes and extra punctuation ("I’ll" vs "I'll", "refund—today") in phrases and judge quotes must still match → normalization test in Task 2.
- A judge response with `turn_index` as a string, extra keys, missing `citations`, or non-JSON text → rule treated as not checked, never as compliant → test in Task 4.
- An existing `policies.db` created by the current schema (no `config`/`severity` columns, legacy rows) opens and lists rules unchanged → test in Task 6.
- Very long transcripts (> 60,000 characters of turns) → no judge call and no silent truncation; the AI rules are reported not checked with a limitation → test in Task 4.
- Config with empty, whitespace-only or duplicate phrases → rejected with 422 at save → test in Task 1 (model) and Task 6 (API).

---

### Task 1: Rule model — new kinds, config, severity, finding method

**Files:**
- Modify: `core/reliability.py` (PolicyKind, PolicyRule, PolicySnapshot, Finding, `_policy_finding`)
- Test: `tests/test_custom_policy_model.py`

**Interfaces:**
- Produces:
  - `PolicyKind = Literal['no_same_day_refund_guarantee','honor_escalation_request','must_say','must_not_say','if_then','ai_judge']`
  - `LEGACY_KINDS: frozenset[str]`
  - `class MustSayConfig(BaseModel)`: `phrases: list[str]` (1–20, each stripped, 1–200 chars, unique case-insensitively), `within_agent_turns: int | None = None` (1–50)
  - `class MustNotSayConfig(BaseModel)`: `phrases: list[str]` (same rules)
  - `class IfThenConfig(BaseModel)`: `trigger_phrases: list[str]`, `required_phrases: list[str]` (same rules), `within_agent_turns: int = 2` (1–10)
  - `class AiJudgeConfig(BaseModel)`: no fields, `extra='forbid'`
  - `PolicyRule.config: dict = {}`, `PolicyRule.severity: Literal['high','medium'] = 'high'`; `PolicyRule.typed_config() -> MustSayConfig | MustNotSayConfig | IfThenConfig | AiJudgeConfig | None` (None for legacy)
  - `JUDGE_PROMPT_VERSION = 'judge-v1'` (defined here so the version hash can use it)
  - `PolicySnapshot` adds `config: dict = {}`, `severity: str = 'high'`
  - `Finding` adds `method: Literal['deterministic','template','ai_judge'] = 'deterministic'`, `judge: JudgeProvenance | None = None`
  - `class JudgeProvenance(BaseModel)`: `provider: str`, `model: str`, `prompt_version: str`, `grounding: Literal['verified','failed']`, `rejected_quotes: list[str] = []`
  - `_policy_finding(rule, title, explanation, evidence, missing_evidence=None, *, method='deterministic', judge=None) -> Finding` — severity when confirmed is `rule.severity` for non-legacy kinds, `'high'` for legacy (unchanged).

- [ ] **Step 1: Write failing tests**

```python
def test_legacy_rule_version_unchanged():
    rule = PolicyRule(id='r', title='t', kind='no_same_day_refund_guarantee', text='Agents must never guarantee same-day refunds.')
    expected = hashlib.sha256(json.dumps(['no_same_day_refund_guarantee', rule.text], ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
    assert rule.version == expected

def test_must_say_config_validated():
    rule = PolicyRule(id='d', title='Disclosure', kind='must_say', text='Agent must read the recording disclosure.',
                      config={'phrases': ['this call is recorded'], 'within_agent_turns': 2})
    assert rule.typed_config().within_agent_turns == 2

@pytest.mark.parametrize('phrases', [[], [''], ['  '], ['Hello', 'hello']])
def test_bad_phrases_rejected(phrases):
    with pytest.raises(ValidationError):
        PolicyRule(id='x', title='t', kind='must_not_say', text='Never say it.', config={'phrases': phrases})

def test_legacy_rule_rejects_config():
    with pytest.raises(ValidationError):
        PolicyRule(id='r', title='t', kind='no_same_day_refund_guarantee', text='Agents must never guarantee same-day refunds.', config={'phrases': ['x']})

def test_ai_judge_version_covers_prompt_version_and_text():
    a = PolicyRule(id='a', title='t', kind='ai_judge', text='Agent must verify identity before sharing balances.')
    b = PolicyRule(id='a', title='t', kind='ai_judge', text='Agent must verify identity before sharing account balances.')
    assert a.version != b.version
    assert a.version == hashlib.sha256(json.dumps(['ai_judge', a.text, {}, 'high', JUDGE_PROMPT_VERSION], ensure_ascii=False, separators=(',', ':'), sort_keys=True).encode()).hexdigest()

def test_inferred_role_never_confirmed_for_template_method():
    rule = PolicyRule(id='n', title='t', kind='must_not_say', text='Never promise.', config={'phrases': ['i promise']})
    ev = [Evidence(turn_index=0, speaker_role='agent', role_source='model_inference', quote='I promise')]
    f = _policy_finding(rule, 'x', 'y', ev, method='template')
    assert f.status == 'needs_review' and 'confirmed_speaker_roles' in f.missing_evidence and f.method == 'template'
```

- [ ] **Step 2: Run — expect FAIL**: `.venv/bin/python -m pytest tests/test_custom_policy_model.py -q`
- [ ] **Step 3: Implement** in `core/reliability.py`. New-kind version payload: `json.dumps([kind, text, config, severity] + ([JUDGE_PROMPT_VERSION] if kind=='ai_judge' else []), ensure_ascii=False, separators=(',',':'), sort_keys=True)`. Legacy payload untouched. `_policy_supported` is applied only to legacy kinds; new kinds require non-empty text only. Store `config` normalized (`typed_config().model_dump()`).
- [ ] **Step 4: Run** new tests plus `tests/test_reliability.py tests/test_reliability_adversarial.py tests/test_reliability_benchmark.py tests/test_policy_store.py` — expect all PASS.
- [ ] **Step 5: Commit** `feat(policies): add custom rule kinds, config and finding method`

### Task 2: Template rule evaluation

**Files:**
- Create: `core/template_rules.py`
- Modify: `core/reliability.py` (`evaluate_reliability` calls template evaluator; skips `ai_judge` rules entirely — they are neither checked nor snapshotted here)
- Test: `tests/test_template_rules.py`

**Interfaces:**
- Consumes: Task 1 models, `_policy_finding`, `_evidence`, `_finding_id`, `_sentences`, `_NEGATED_OR_REPORTED`, `_QUOTED` from `core/reliability.py`.
- Produces:
  - `normalize_text(text: str) -> str` — lowercase, NFKC, curly quotes/apostrophes → straight, dashes → space, strip punctuation except apostrophes, collapse whitespace. (Task 3 reuses it.)
  - `phrase_in(text: str, phrase: str) -> bool` — word-boundary match on normalized text.
  - `evaluate_template_rules(valid_turns: list[tuple[int, dict]], rules: list[PolicyRule]) -> list[Finding]`

Behavior (all findings `method='template'`, `policy_id=rule.id`):
- `must_not_say`: per sentence of turns with role in (`agent`, `unknown`, None). Match → `_policy_finding`; if the sentence matches `_NEGATED_OR_REPORTED` or `_QUOTED`, add `statement_intent` to missing evidence.
- `must_say`: consider turns with role `agent`. Window = first `within_agent_turns` agent turns (all if None). Phrase found → no finding. No agent turns, or fewer agent turns than the window → `insufficient_evidence`, `needs_review`, severity `info`, missing `['agent_turns']`. Otherwise → `policy_violation`, `needs_review`, severity `medium`, `evidence=[]`, missing `['absence_unprovable']`. (Construct directly; do not route empty evidence through `_policy_finding`.)
- `if_then`: for each customer-role sentence matching a trigger, look at the next `within_agent_turns` agent turns. Required phrase found → none. Fewer agent turns remain and none matched → `insufficient_evidence` with trigger as evidence. Otherwise → `_policy_finding` with trigger evidence and missing `['absence_unprovable']` (so never confirmed). One finding per trigger occurrence.

- [ ] **Step 1: Failing tests** (turns built with `role_source='transcript_label'` unless stated):
  - `test_must_not_say_confirmed_on_labeled_agent` → status `confirmed`, severity = rule severity, quote = matching sentence.
  - `test_must_not_say_negated_needs_review` ("I can't promise a refund today" vs phrase "promise a refund today") → `needs_review`, `statement_intent` in missing.
  - `test_must_not_say_ignores_customer_turns`.
  - `test_must_not_say_inferred_role_needs_review` (`role_source='model_inference'`) → `confirmed_speaker_roles` in missing.
  - `test_must_say_found_within_window` / `test_must_say_missing_is_review_not_confirmed` (category `policy_violation`, status `needs_review`, `absence_unprovable`) / `test_must_say_too_few_agent_turns_insufficient`.
  - `test_if_then_satisfied`, `test_if_then_violation_cites_trigger`, `test_if_then_call_ends_early_insufficient`.
  - `test_normalization_curly_quotes_and_dashes`: `phrase_in('I’ll refund—today', "I'll refund today")` is True.
  - `test_ai_judge_rules_ignored_by_sync_evaluator`: report from `evaluate_reliability` has no ai rule id in `checked_rule_ids` or snapshots.
- [ ] **Step 2: Run — FAIL**: `.venv/bin/python -m pytest tests/test_template_rules.py -q`
- [ ] **Step 3: Implement.** Also: when only template rules are active, `status='assessed'` rules match existing logic (active non-AI rules + agent turns). Update the first limitation string only when legacy rules are active; add `'Template rules match exact phrases after normalization; paraphrases are not detected.'` when template rules are active.
- [ ] **Step 4: Run** new tests + all `tests/test_reliability*.py` — PASS.
- [ ] **Step 5: Commit** `feat(policies): deterministic template rules`

### Task 3: Quote grounding

**Files:**
- Create: `core/grounding.py`
- Test: `tests/test_grounding.py`

**Interfaces:**
- Consumes: `normalize_text` (Task 2).
- Produces:
  - `class Citation(BaseModel)`: `turn_index: int`, `quote: str` (strict types; `extra='ignore'`)
  - `class CitationCheck(BaseModel)`: `citation: Citation`, `verified: bool`, `reason: Literal['ok','turn_out_of_range','empty_quote','quote_not_found']`
  - `verify_citations(turns: list[dict], citations: list[Citation]) -> list[CitationCheck]` — verified iff index in range, normalized quote has ≥ 2 characters, and normalized quote is a substring of the normalized turn text.

- [ ] **Step 1: Failing tests**: `test_exact_quote_verified`, `test_case_and_curly_quote_insensitive`, `test_paraphrase_rejected`, `test_quote_from_other_turn_rejected` (quote exists in turn 1, cited as turn 0 → `quote_not_found`), `test_out_of_range`, `test_empty_quote`.
- [ ] **Step 2: Run — FAIL.** `.venv/bin/python -m pytest tests/test_grounding.py -q`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run — PASS.**
- [ ] **Step 5: Commit** `feat(policies): mechanical quote grounding`

### Task 4: AI judge

**Files:**
- Create: `core/policy_judge.py`
- Test: `tests/test_policy_judge.py`

**Interfaces:**
- Consumes: Tasks 1–3; `ProviderRegistry.call(name=None, **complete_kwargs) -> CompletionResult` (`content`, `provider`, `model`).
- Produces:
  - `JudgeCall = Callable[..., Awaitable[CompletionResult]]` (same kwargs as `ProviderRegistry.call`: `prompt`, `temperature`, `response_format`)
  - `MAX_AI_RULES = 10`; `MAX_TRANSCRIPT_CHARS = 60_000`
  - `class JudgeOutcome(BaseModel)`: `findings: list[Finding]`, `checked_rule_ids: list[str]`, `snapshots: list[PolicySnapshot]`, `limitations: list[str]`
  - `async def judge_rules(turns: list[dict], rules: list[PolicyRule], *, call: JudgeCall | None = None, timeout_s: float | None = None, concurrency: int = 3) -> JudgeOutcome` — `call` defaults to `ProviderRegistry.call`; `timeout_s` defaults to env `JUDGE_TIMEOUT_SECONDS` or 30.
  - Judge JSON contract: `{"verdict": "violated"|"complied"|"not_applicable"|"unclear", "citations": [{"turn_index": int, "quote": str}], "reasoning": str}`.

Behavior: only enabled `ai_judge` rules; first `MAX_AI_RULES` by id, rest → limitation, not checked. Prompt lists numbered turns as `[i] role: text`; if total chars > `MAX_TRANSCRIPT_CHARS` → no call, all AI rules not checked, limitation. Every enabled AI rule gets a snapshot. Per verdict (finding `method='ai_judge'`, `judge=JudgeProvenance(provider, model, JUDGE_PROMPT_VERSION, grounding, rejected_quotes)`):
- `violated` + all citations verified + ≥1 cited turn with role `agent` → `_policy_finding` (role rule applies).
- `violated` otherwise → `unverified_claim`, `needs_review`, severity `medium`, evidence = verified citations only, missing `['grounded_quotes']`, grounding `failed`.
- `unclear` → `insufficient_evidence`, `needs_review`, severity `info`.
- `complied`/`not_applicable` → no finding; rule in `checked_rule_ids`.
- Exception, timeout, non-JSON, schema mismatch (e.g. `turn_index` not an int, unknown verdict) → rule NOT in `checked_rule_ids`; limitation `"AI rule '<title>' was not checked: <reason>."`

- [ ] **Step 1: Failing tests** with a fake `call` returning canned `CompletionResult`s:
  - `test_grounded_violation_confirmed` (labeled roles) — `status=='confirmed'`, `judge.grounding=='verified'`, `judge.provider`/`model` from the result.
  - `test_grounded_violation_inferred_roles_needs_review` — `role_source='model_inference'` → `needs_review`, `confirmed_speaker_roles` in missing.
  - `test_fabricated_quote_becomes_unverified_claim` — `category=='unverified_claim'`, fabricated quote in `judge.rejected_quotes`, not in evidence.
  - `test_violation_citing_only_customer_is_unverified`.
  - `test_complied_checked_without_finding`, `test_unclear_insufficient_evidence`.
  - `@pytest.mark.parametrize` `test_bad_judge_output_not_checked` over: `'not json'`, `'{"verdict":"violated"}'`, `'{"verdict":"maybe","citations":[]}'`, `'{"verdict":"violated","citations":[{"turn_index":"1","quote":"x"}]}'` → rule absent from `checked_rule_ids`, limitation present, no finding.
  - `test_timeout_not_checked` (fake call sleeps > `timeout_s=0.01`).
  - `test_eleventh_rule_not_checked`, `test_oversized_transcript_not_checked` (call never invoked).
- [ ] **Step 2: Run — FAIL.** `.venv/bin/python -m pytest tests/test_policy_judge.py -q`
- [ ] **Step 3: Implement.** Prompt states the rule text, asks for exact verbatim quotes, and the JSON contract; wording is the implementer's.
- [ ] **Step 4: Run — PASS.**
- [ ] **Step 5: Commit** `feat(policies): grounded AI judge for plain-English rules`

### Task 5: Merge into one assessment; wire pipeline and Bolna QA

**Files:**
- Create: `core/policy_assessment.py`
- Modify: `core/pipeline.py` (`assess_reliability`), `core/staging_qa.py` (`process_qa_call`)
- Test: `tests/test_policy_assessment.py`; extend existing staging QA test file (find with `grep -l process_qa_call tests/`)

**Interfaces:**
- Consumes: `evaluate_reliability`, `judge_rules`, `JudgeCall`.
- Produces: `async def assess_policies(turns: list[dict], policies: list[PolicyRule], *, judge_call: JudgeCall | None = None) -> ReliabilityReport` — runs `evaluate_reliability`, then `judge_rules` only if any enabled AI rule exists; appends judge findings, checked ids, snapshots, limitations. If report status was `insufficient_evidence` only because no non-AI rules were active, and the judge checked ≥1 rule and an agent turn exists, status becomes `assessed`; remove the "No supported company policies are enabled." limitation in that case.

- [ ] **Step 1: Failing tests**: `test_no_ai_rules_never_calls_judge` (call fake raises if invoked); `test_ai_only_policies_assessed`; `test_judge_failure_keeps_template_findings`; `test_pipeline_uses_assess_policies` (monkeypatch `core.policy_assessment.assess_policies`, assert pipeline result `reliability` comes from it); staging QA: `test_qa_summary_mentions_ai_judge_when_ai_rules_enabled` — executive summary no longer says "No LLM evaluator was called" when the judge ran, and still says it when it didn't.
- [ ] **Step 2: Run — FAIL.**
- [ ] **Step 3: Implement.** Pipeline keeps its existing exception fallback. In staging QA, `policy_scope` text: append "AI-judged rules: quotes verified against the transcript." when the judge ran.
- [ ] **Step 4: Run** new tests + full backend suite `.venv/bin/python -m pytest -q` — PASS.
- [ ] **Step 5: Commit** `feat(policies): merge template and AI rules into reliability assessment`

### Task 6: Storage migration and API

**Files:**
- Modify: `core/policy_store.py`, `api/routes.py:220-255`
- Test: `tests/test_policy_store.py`, `tests/test_reliability_api.py`

**Interfaces:**
- Consumes: Task 1 `PolicyRule`.
- Produces: `policy_rules` table columns `config TEXT NOT NULL DEFAULT '{}'`, `severity TEXT NOT NULL DEFAULT 'high'` (added with `ALTER TABLE ... ADD COLUMN` when `PRAGMA table_info` lacks them). `PolicyRuleRequest` adds `kind: PolicyKind` (full set), `config: dict = {}`, `severity: Literal['high','medium'] = 'high'`. POST returns 422 with the pydantic error message for new kinds (legacy kinds keep their current message); returns 422 `"At most 10 AI-judged rules can be enabled"` when saving would exceed `MAX_AI_RULES` enabled AI rules.

- [ ] **Step 1: Failing tests**: `test_old_schema_db_migrates` (create table with the old 6 columns + one legacy row, open `PolicyStore`, list → same rule and same version); `test_roundtrip_config_and_severity`; API: `test_save_must_say_rule`, `test_save_rule_duplicate_phrases_422`, `test_eleventh_ai_rule_422`, `test_legacy_save_message_unchanged`.
- [ ] **Step 2: Run — FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `tests/test_policy_store.py tests/test_reliability_api.py` — PASS.
- [ ] **Step 5: Commit** `feat(policies): persist and expose custom rule config`

### Task 7: Custom policy benchmark

**Files:**
- Create: `core/custom_policy_benchmark.py`, `core/data/custom_policy_cases.json`
- Test: `tests/test_custom_policy_benchmark.py`

**Interfaces:**
- Consumes: `assess_policies`, `JudgeCall`.
- Produces:
  - Dataset `version: '1'`, `policies: list[PolicyRule]`, `cases[]` each with `id, name, purpose, policies, turns, expected_status, expected: list[FindingLabel-like with policy_id instead of policy_kind and method]`, and `judge_responses: dict[rule_id, str]` (recorded raw judge output). Cases flagged `fabricated: true` contain at least one citation quote not present in the transcript.
  - `class CustomBenchmarkResult(BaseModel)`: `total_cases, passed_cases, verdict_accuracy: float, violation_precision: float, violation_recall: float, fabricated_cases: int, fabricated_caught: int, cases: list[...]`
  - `async def run_custom_policy_benchmark(path=None, *, live: bool = False) -> CustomBenchmarkResult` — `live=False` replays `judge_responses`; `live=True` uses `ProviderRegistry.call` and reports metrics only (no pass/fail on expectations for AI rules; `fabricated_*` counts judge outputs whose quotes failed grounding).
  - CLI: `python -m core.custom_policy_benchmark [--live] [--json]` prints the summary.
- Dataset: ≥ 32 cases — ≥ 6 each for `must_say`, `must_not_say`, `if_then`, ≥ 14 `ai_judge` (≥ 5 fabricated-quote, ≥ 2 inferred-role, ≥ 2 unclear, ≥ 2 complied, ≥ 1 customer-only citation). All synthetic; fictional company names.

- [ ] **Step 1: Failing tests**: `test_replay_all_cases_pass` (`passed_cases == total_cases`); `test_every_fabricated_case_caught` (`fabricated_caught == fabricated_cases >= 5`); `test_dataset_ids_unique_and_references_valid`; `test_legacy_benchmark_unchanged` (`run_reliability_benchmark()` totals equal the values asserted in `tests/test_reliability_benchmark.py`).
- [ ] **Step 2: Run — FAIL.**
- [ ] **Step 3: Implement** module + dataset.
- [ ] **Step 4: Run — PASS.**
- [ ] **Step 5: Commit** `feat(policies): custom policy and judge-grounding benchmark`

### Task 8: Synthetic demo scenarios

**Files:**
- Modify: `core/reliability_demo.py`, `api/routes.py` (`seed_reliability_demo` if it needs the async path), any count assertions in `tests/test_reliability_demo.py`, `frontend/tests/*`, `docs/demo-walkthrough.md`, README "six examples" text
- Test: `tests/test_reliability_demo.py`

**Interfaces:**
- Consumes: `assess_policies` with a recorded `judge_call` (returns fixed `CompletionResult(provider='recorded', model='recorded-judge-v1', content=...)`).
- Produces: two new scenarios: `demo-review-disclosure` (`must_say` "this call is recorded" missing → needs-review absence finding) and `demo-review-ai-identity` (AI rule "Agent must verify the caller's identity before sharing account details." → grounded confirmed violation, provider shown as `recorded`). Their `provider.name` is `'recorded'` and summaries say the AI verdict is a recorded example.

- [ ] **Step 1: Failing tests**: `test_demo_has_template_and_ai_scenarios`; `test_demo_ai_finding_is_grounded_and_labeled_recorded`; `test_demo_needs_no_provider_key` (env without keys; `ProviderRegistry.call` monkeypatched to raise).
- [ ] **Step 2: Run — FAIL.** Make `demo_scenarios` async only if needed; update all callers (`core/staging_demo.py`, `api/routes.py`).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** full backend suite — PASS.
- [ ] **Step 5: Commit** `feat(demo): template and AI-judged policy scenarios`

### Task 9: Frontend — rule editor and finding badges

**Files:**
- Modify: `frontend/src/lib/reliability.ts`, `frontend/src/components/policy-rules.tsx`, `frontend/src/components/call-review.tsx` (finding card, ~line 78–87), `frontend/src/lib/api.ts` if `savePolicyRule` types need it
- Test: `frontend/tests/call-review.test.mjs`, create `frontend/tests/policy-rules.test.mjs` (same transpile-and-render pattern as `call-review.test.mjs`)

**Interfaces:**
- Consumes: API shape from Task 6; Finding `method`, `judge` from Task 1.
- Produces: TS types mirroring Task 1 (`PolicyKind` union, `config`, `severity`, `method`, `judge`). Rule editor: type selector with labels "Agent must say…", "Agent must never say…", "If caller says… agent must reply…", "Plain-English rule (AI-judged)", the two legacy labels; phrase lists as one-per-line textareas; window number input; severity select. Finding badge text exactly: `Template rule`, `AI-judged · quotes verified`, `AI-judged · quote not found`; AI findings show `provider / model` and list `rejected_quotes` under "Quotes not found in transcript".

- [ ] **Step 1: Failing tests**: `ai finding shows verified badge and model`, `fabricated quote finding lists rejected quotes`, `template finding shows template badge`, `legacy finding shows no method badge`; policy-rules: `editor renders all six rule types`.
- [ ] **Step 2: Run — FAIL**: `cd frontend && npm test`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run lint && npx tsc --noEmit` — PASS.
- [ ] **Step 5: Commit** `feat(ui): custom policy editor and finding provenance badges`

### Task 10: Docs and final verification

**Files:**
- Modify: `README.md` (workflow section 1: custom rules + grounded judge; "Engineering decisions" row: "An AI judge can cite words nobody said" → grounding), create `docs/custom-policies.md` (rule types, outcome table from spec, benchmark command, how to read badges)

- [ ] **Step 1: Write docs.** Benchmark numbers: include replay results; leave a clearly marked "Live judge results: not yet run" line (Shivam runs `--live` with a key).
- [ ] **Step 2: Verify**: `.venv/bin/python -m pytest -q` (all pass), `cd frontend && npm test && npm run lint`, `.venv/bin/python -m core.custom_policy_benchmark` prints `fabricated_caught == fabricated_cases`.
- [ ] **Step 3: Commit** `docs: custom policies and judge grounding`
