# Custom policies and judge grounding

Configure policies in **Settings → Policies**. A policy is assessed against the attributed transcript turns. Each assessment stores policy snapshots and the rule IDs that were checked. A checked rule with no finding does not prove overall compliance.

## Rule types

| Kind | What it checks | Configuration |
| --- | --- | --- |
| `must_say` | The agent says at least one configured phrase. Optionally limit the check to the first N agent turns. | 1–20 phrases, each 1–200 characters; optional `within_agent_turns` from 1 to 50. |
| `must_not_say` | A configured phrase appears in an agent or unknown-role turn. A negated or quoted sentence needs review. | 1–20 phrases, each 1–200 characters. |
| `if_then` | When the customer says a trigger phrase, the agent says a required phrase within the next N agent turns. | 1–20 trigger phrases and 1–20 required phrases, each 1–200 characters; `within_agent_turns` from 1 to 10, default 2. |
| `ai_judge` | A model evaluates a plain-English rule and returns a verdict with cited transcript turns and quotes. | Plain-English rule text. At most 10 enabled AI rules are checked per call. |

Phrase matching is case-insensitive after Unicode, punctuation, dash, and whitespace normalization, and uses word boundaries. It is exact phrase matching, not semantic or fuzzy matching. For `must_say` and `if_then`, transcript absence cannot prove the agent did not say a phrase: a missing phrase produces a needs-review violation when enough turns are present. Too few turns produce insufficient evidence. For `must_not_say`, a phrase in a negated or quoted sentence requires review.

The two existing legacy rules remain supported: `no_same_day_refund_guarantee` and `honor_escalation_request`. They retain their bounded policy wording and existing deterministic evaluation.

## Finding outcomes

The table describes AI judge outcomes. Template rules also use `policy_violation`, `insufficient_evidence`, and `needs_review` where transcript absence or ambiguous intent cannot establish a confirmed violation.

| Judge result | Citation / call result | Finding and check status |
| --- | --- | --- |
| `violated` | Every quote appears in its cited turn, there is at least one quote, and at least one evidence quote is from the agent | `policy_violation`; normally `confirmed`, method `ai_judge`. Role attribution can downgrade it as described below. |
| `violated` | Any quote is missing, out of range, or too short; or there is no valid agent quote | `unverified_claim`, `needs_review`, method `ai_judge`; `missing_evidence` contains `grounded_quotes`, and rejected quotes are recorded in judge provenance. |
| `unclear` | Any citation result | `insufficient_evidence`, `needs_review`. |
| `complied` or `not_applicable` | Judge response is valid | No finding; the rule ID is included in `checked_rule_ids`. |
| Judge request fails, times out, or returns invalid data | The rule could not be evaluated | No finding; the rule ID is not included in `checked_rule_ids`, and a limitation describes the failure. |

Quote matching compares normalized text against only the cited turn. Normalization handles case, whitespace, punctuation, Unicode compatibility forms, and dash variants. The judge and grounding check use the attributed turns (`transcript_speakers`), not STT reference or aligned text. An AI rule is not checked when the transcript exceeds 60,000 characters. If more than 10 enabled AI rules are configured, only the first 10 by rule ID are checked and remaining rules have a limitation.

A finding is `confirmed` only if every evidence turn has an agent or customer role supplied by a transcript label (`role_source == transcript_label`). If any evidence role was inferred, the finding needs review and records `confirmed_speaker_roles` as missing evidence. This applies to template and AI findings. AI findings also record the provider and model that actually ran, including a registry fallback, plus the prompt version and rejected quotes.

## Reading review badges

The call review displays these method badges:

- **Template rule** — deterministic phrase-rule finding.
- **AI-judged · quotes verified** — the judge's violation citations passed quote grounding.
- **AI-judged · quote not found** — grounding failed; inspect rejected quotes and the needs-review finding.
- **AI-judged** — AI method is known, but no grounding status is present.

AI findings show **Judge reasoning**, the recorded provider/model when available, and **Quotes not found in transcript** for rejected quotes. Transcript evidence links to its cited turn and shows an inferred-role label when applicable. A verified quote establishes that the words occur in the turn; it does not independently establish the judge's interpretation of the policy.

## Benchmark

Run the offline replay, which uses recorded judge responses and requires no API key:

```bash
.venv/bin/python -m core.custom_policy_benchmark
```

Replay results: `cases=35/35 verdict_accuracy=1.000 violation_precision=1.000 violation_recall=1.000 fabricated_caught=5/5`.

This replay tests quote grounding, response mapping, and deterministic rule behavior against fixtures. It does not measure model quality because judge responses are recorded. In particular, the fabricated-quote result measures fixture quotes rejected by grounding, not a live model's fabrication rate.

Live judge results: not yet run. The owner runs `python -m core.custom_policy_benchmark --live` with their own API key. Live mode makes real judge calls and reports metrics; it has no pass threshold.
