# Custom policies: template rules + grounded AI judge

Status: draft for approval · 2026-12-11

## Intent and why

VoiceScope's policy checker supports exactly two hard-coded rules
(`no_same_day_refund_guarantee`, `honor_escalation_request` in
`core/reliability.py`), and even their wording must match a fixed regex.
No real voice AI team could use it on their own policies.

This change lets a team write its own rules while keeping VoiceScope's core
promise: **every finding is backed by exact, verifiable quotes from the call.**

The goal behind it is to get hired at Cekura. Cekura scores calls with
LLM-judged metrics; the hardest problem with LLM judges is that they make
claims the call doesn't support. Showing a judge whose quotes are
mechanically verified — and a benchmark that measures how often the judge
fabricates evidence — is the piece that speaks directly to their problem.

## Goals

1. **Template rules (deterministic, no model calls).** Three types:
   - `must_say` — the agent must say one of these phrases (optionally within
     the first N agent turns).
   - `must_not_say` — the agent must never say any of these phrases.
   - `if_then` — if the caller says one of trigger phrases X, the agent must
     respond with one of phrases Y within the next N agent turns.
2. **AI-judged rules (plain English).** E.g. "Agent must read the recording
   disclosure before collecting payment details." A model judges each call
   and must cite turn indexes and exact quotes. Code then verifies every quote.
3. **Grounding check** on every AI verdict: each quote must appear in the
   cited turn (after normalizing case, whitespace and punctuation), and the
   cited turn's speaker role must fit the claim (a violation needs at least
   one agent quote).
4. **Honest outcomes**, using the existing `Finding` categories:
   | Judge says | Quotes verify? | Finding |
   |---|---|---|
   | violated | all verified | `policy_violation`, `confirmed`, method `ai_judge` |
   | violated | any fail | `unverified_claim`, `needs_review`, failed quotes listed in `missing_evidence` |
   | unclear | — | `insufficient_evidence`, `needs_review` |
   | complied / not applicable | — | no finding; rule listed in `checked_rule_ids` |
   | judge call failed / timed out | — | no finding; rule NOT in `checked_rule_ids`; a limitation says it was not checked |
5. **Findings show how they were made**: new `method` field
   (`deterministic` | `template` | `ai_judge`) and, for AI findings, the
   grounding result. UI shows a badge: "Template rule" or
   "AI-judged · quotes verified" / "AI-judged · quote not found".
6. **Rule authoring UI** in the existing Settings policy panel
   (`frontend/src/components/policy-rules.tsx`): pick a rule type, fill its
   fields; plain-English rules get a text box.
7. **Judge benchmark.** Extend the reliability benchmark with labeled cases
   for custom rules:
   - CI mode: recorded judge responses (fixtures), including deliberately
     fabricated quotes, so grounding logic is tested without provider keys.
   - Live mode (opt-in CLI flag, needs a key): runs the real judge and
     reports verdict accuracy, precision/recall on violations, and the
     **fabricated-quote rate** caught by grounding. Results get written up in
     the docs — this is the headline for Cekura.
8. **Synthetic demo** gets new example calls exercising one template rule
   and one AI rule. In demo mode the judge responses come from recorded
   fixtures (no key needed) and are labeled as recorded.

## Non-goals

- Vapi/Retell ingestion and the cross-call dashboard (separate projects, next).
- Pre-launch call simulation.
- User-supplied regex (ReDoS risk, unfriendly); phrases only.
- "Try this rule on a past call" dry-run button — nice later, not now.

## Anti-goals (failure even if it "works")

- An AI verdict shown as a confirmed violation when its quotes don't check out.
- A call reported compliant with a rule the judge never actually evaluated.
- Any change in behavior or benchmark results for the two existing built-in rules.
- The synthetic demo needing a provider key.

## Constraints

- Policy assessment runs before the LLM analysis stage, and a model failure
  must not erase findings (existing pipeline rule). Template rules and
  built-ins always run; AI rules failing only adds limitations.
- Rule `version` stays a content hash; for AI rules it also covers the judge
  model and prompt version, so stored snapshots say exactly what was applied.
- Existing `policies.db` files must keep working (add columns, don't rebuild).
- Use the existing `ProviderRegistry` (fallbacks, circuit breakers, cost
  tracking). Temperature 0, JSON response format.
- No new frontend or backend dependencies unless clearly needed.

## Approaches considered

- **A. AI judge with quote verification only.** Most flexible; costs a model
  call per rule per call and varies run to run.
- **B. Rule template language only.** Predictable and free, but too rigid for
  real policies and less relevant to Cekura.
- **C. Both (chosen by Shivam).** Templates for simple rules, the judge for
  the rest. Strongest demo; roughly twice the work.

## Decided how

- `PolicyRule` gains a `config` (validated per kind) and the kind set grows to
  `must_say`, `must_not_say`, `if_then`, `ai_judge`, plus the two legacy kinds
  unchanged. The legacy exact-wording check stays for legacy kinds only.
- Storage: `policy_rules` gets a `config TEXT` JSON column via
  `ALTER TABLE ... ADD COLUMN` when missing.
- One judge call per AI rule per call (isolates failures; simpler grounding).
  Max 10 enabled AI rules; per-call timeout and bounded concurrency.
- `evaluate_reliability` stays synchronous and deterministic (benchmarks and
  tests depend on that); a new async step evaluates AI rules and merges into
  the same `ReliabilityReport`.

## My calls (correct any)

- Grounded AI violations are `confirmed`, not `needs_review`. The badge makes
  the method visible; grounding makes "confirmed" defensible. Otherwise AI
  rules would never produce a real finding.
- `must_not_say` matches in negated or quoted sentences ("I can't guarantee
  that") become `needs_review`, not `confirmed`, reusing the existing
  negation/quote detection.
- Phrase matching is case-insensitive on normalized text with word
  boundaries; no fuzzy matching.
- Severity is set per rule (default `high` for violations).
- **Speaker-role rule stays.** As today, a violation is `confirmed` only when
  every evidence turn's role came from the transcript label
  (`role_source == 'transcript_label'`); inferred roles downgrade to
  `needs_review` with `confirmed_speaker_roles` in `missing_evidence`. This
  applies to template and AI findings alike.
- **Judge model provenance.** The rule version hashes rule kind, config and
  judge prompt version. The provider/model that actually ran (after any
  registry fallback) is recorded on each AI finding and in the report, so a
  fallback is visible rather than hidden.
- **What text is judged.** The judge and the grounding check both use the
  attributed speaker turns (`transcript_speakers`), the same input the
  deterministic rules use. STT reference/aligned text is not used.
- **Where AI rules run.** Wherever reliability is assessed on real calls: the
  upload pipeline and the Bolna QA ingest. They cost money only when a team
  enables an AI rule. The synthetic demo uses recorded judge responses; the
  benchmark uses fixtures unless the live flag is passed.
- **Absence findings (`must_say`, `if_then`).** A required phrase missing
  from a call with agent-labeled turns gives `policy_violation`,
  `needs_review` (no quote can prove absence; transcription may have missed
  it), with the reason in `missing_evidence`. If the call has fewer agent
  turns than the rule's window, or none labeled as agent, the result is
  `insufficient_evidence`. For `if_then`, the trigger quote is the evidence.
- **Benchmark gates.** CI fails unless grounding rejects 100% of the
  fabricated-quote fixtures and all existing built-in benchmark results are
  unchanged. Live mode reports metrics only; no pass bar.

## Left to the builder

Judge prompt wording, exact normalization rules, the JSON schema of judge
output, UI layout of the form and badges, number and content of benchmark
cases (aim for 30+ across the four new kinds, including adversarial ones),
and file/module structure.
