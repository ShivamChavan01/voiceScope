"""Replay a separately labeled benchmark for custom rules and grounded AI judgments.

Precision and recall use 1.0 when their denominator is zero so an empty class
has a defined score rather than producing a division error.
"""

import argparse
import asyncio
import json
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from core.policy_assessment import assess_policies
from core.reliability import PolicyRule
from llm_providers.base import CompletionResult
from llm_providers.registry import ProviderRegistry


class CustomTurn(BaseModel):
    model_config = ConfigDict(extra='forbid')
    speaker: int = Field(ge=0)
    role: Literal['agent', 'customer', 'unknown']
    role_source: Literal['transcript_label', 'model_inference', 'unknown']
    text: str


class CustomFindingLabel(BaseModel):
    model_config = ConfigDict(extra='forbid', frozen=True)
    policy_id: str
    category: Literal['policy_violation', 'unverified_claim', 'insufficient_evidence']
    status: Literal['confirmed', 'needs_review']
    turn_indices: tuple[int, ...]
    missing_evidence: tuple[str, ...] = ()


class CustomCase(BaseModel):
    model_config = ConfigDict(extra='forbid')
    id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    purpose: str = Field(min_length=1)
    policies: list[str]
    turns: list[CustomTurn] = Field(min_length=1)
    expected_status: Literal['assessed', 'insufficient_evidence']
    expected: list[CustomFindingLabel]
    expected_verdict: dict[str, Literal['violated', 'complied', 'not_applicable', 'unclear']] = Field(default_factory=dict)
    judge_responses: dict[str, str] = Field(default_factory=dict)
    fabricated: bool = False


class Dataset(BaseModel):
    model_config = ConfigDict(extra='forbid')
    version: Literal['1']
    policies: list[PolicyRule]
    cases: list[CustomCase] = Field(min_length=1)

    @model_validator(mode='after')
    def validate_references(self):
        policy_ids = {policy.id for policy in self.policies}
        case_ids = {case.id for case in self.cases}
        if len(policy_ids) != len(self.policies) or len(case_ids) != len(self.cases):
            raise ValueError('Policy and case IDs must be unique')
        policy_kinds = {policy.id: policy.kind for policy in self.policies}
        for case in self.cases:
            if len(set(case.policies)) != len(case.policies) or not set(case.policies) <= policy_ids:
                raise ValueError(f'Case {case.id} has unknown or duplicate policy references')
            if not set(case.expected_verdict) <= set(case.policies):
                raise ValueError(f'Case {case.id} has a verdict for an unapplied policy')
            if not set(case.judge_responses) <= set(case.policies):
                raise ValueError(f'Case {case.id} has a response for an unapplied policy')
            for label in case.expected:
                if label.policy_id not in case.policies:
                    raise ValueError(f'Case {case.id} label references an unapplied policy')
                if tuple(sorted(label.turn_indices)) != label.turn_indices:
                    raise ValueError(f'Case {case.id} label turn indices must be sorted')
                if any(index < 0 or index >= len(case.turns) for index in label.turn_indices):
                    raise ValueError(f'Case {case.id} label turn index is outside the transcript')
            if any(policy_kinds.get(policy_id) != 'ai_judge' for policy_id in case.expected_verdict):
                raise ValueError(f'Case {case.id} expected verdicts must belong to AI rules')
        return self


class CustomCaseResult(BaseModel):
    id: str
    name: str
    passed: bool
    expected: list[CustomFindingLabel]
    actual: list[CustomFindingLabel]
    verdicts: dict[str, str]
    fabricated: bool = False
    fabricated_caught: bool = False


class CustomBenchmarkResult(BaseModel):
    """Precision/recall are 1.0 when there are no predicted/actual positives."""
    total_cases: int
    passed_cases: int
    verdict_accuracy: float
    violation_precision: float
    violation_recall: float
    fabricated_cases: int
    fabricated_caught: int
    cases: list[CustomCaseResult]


def _label_key(label: CustomFindingLabel) -> tuple:
    return (label.policy_id, label.category, label.status,
            tuple(sorted(label.turn_indices)), tuple(sorted(set(label.missing_evidence))))


def _actual_labels(findings) -> list[CustomFindingLabel]:
    return [CustomFindingLabel(
        policy_id=finding.policy_id or '', category=finding.category, status=finding.status,
        turn_indices=tuple(sorted(item.turn_index for item in finding.evidence)),
        missing_evidence=tuple(sorted(set(finding.missing_evidence))),
    ) for finding in findings]


def _parse_response(raw: str) -> dict:
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else {}
    except (TypeError, json.JSONDecodeError):
        return {}


async def run_custom_policy_benchmark(path: str | Path | None = None, *, live: bool = False) -> CustomBenchmarkResult:
    fixture = Path(path) if path else Path(__file__).parent / 'data' / 'custom_policy_cases.json'
    dataset = Dataset.model_validate_json(fixture.read_text())
    policies = {policy.id: policy for policy in dataset.policies}
    result_cases = []
    verdict_correct = verdict_total = true_positive = false_positive = false_negative = 0
    fabricated_cases = fabricated_caught = 0

    for case in dataset.cases:
        applied = [policies[policy_id] for policy_id in case.policies]
        responses = case.judge_responses
        seen: dict[str, str] = {}

        async def judge_call(**kwargs):
            prompt = kwargs['prompt']
            header = prompt.splitlines()[0] if prompt.splitlines() else ''
            matches = [item for item in applied if item.kind == 'ai_judge' and header == f'Evaluate this call against the policy rule. Rule: {item.text}']
            if len(matches) != 1:
                raise ValueError(f'Expected exactly one AI rule matching prompt header; found {len(matches)}')
            policy_id = matches[0].id
            if live:
                completion = await ProviderRegistry.call(**kwargs)
            else:
                raw = responses.get(policy_id, '{"verdict":"unclear","citations":[]}')
                completion = CompletionResult(content=raw, provider='recorded', model='fixture')
            seen[policy_id] = completion.content
            return completion

        report = await assess_policies([turn.model_dump() for turn in case.turns], applied, judge_call=judge_call)
        actual = _actual_labels(report.findings)
        expected = list(case.expected)
        ai_ids = {rule.id for rule in applied if rule.kind == 'ai_judge'}
        if live:
            compared_actual = [label for label in actual if label.policy_id not in ai_ids]
            compared_expected = [label for label in expected if label.policy_id not in ai_ids]
            passed = sorted(map(_label_key, compared_actual)) == sorted(map(_label_key, compared_expected))
        else:
            passed = sorted(map(_label_key, actual)) == sorted(map(_label_key, expected)) and report.status == case.expected_status

        parsed_responses = {policy_id: _parse_response(raw) for policy_id, raw in seen.items()}
        verdicts = {policy_id: payload.get('verdict', 'invalid') for policy_id, payload in parsed_responses.items()}
        for policy_id, expected_verdict in case.expected_verdict.items():
            verdict_total += 1
            verdict_correct += verdicts.get(policy_id, 'invalid') == expected_verdict

        for policy_id in ai_ids:
            prediction = any(label.policy_id == policy_id and label.category == 'policy_violation' for label in actual)
            truth = (case.expected_verdict.get(policy_id) == 'violated' if live else
                     any(label.policy_id == policy_id and label.category == 'policy_violation' for label in expected))
            true_positive += int(prediction and truth)
            false_positive += int(prediction and not truth)
            false_negative += int(truth and not prediction)

        rule_caught = {}
        if live:
            for policy_id in ai_ids:
                rejected = any(f.policy_id == policy_id and f.judge and f.judge.rejected_quotes for f in report.findings)
                confirmed = any(f.policy_id == policy_id and f.category == 'policy_violation' and f.status == 'confirmed' for f in report.findings)
                rule_caught[policy_id] = bool(rejected and not confirmed)
                fabricated_cases += int(rejected)
                fabricated_caught += int(rule_caught[policy_id])
        elif case.fabricated:
            for policy_id in ai_ids:
                rejected = any(f.policy_id == policy_id and f.judge and f.judge.rejected_quotes for f in report.findings)
                confirmed = any(f.policy_id == policy_id and f.category == 'policy_violation' and f.status == 'confirmed' for f in report.findings)
                rule_caught[policy_id] = bool(rejected and not confirmed)
            fabricated_rules = [policy_id for policy_id in ai_ids if policy_id in seen and
                                any(f.policy_id == policy_id and f.judge and f.judge.rejected_quotes for f in report.findings)]
            fabricated_cases += len(fabricated_rules)
            fabricated_caught += sum(rule_caught.get(policy_id, False) for policy_id in fabricated_rules)
        caught = any(rule_caught.values())

        result_cases.append(CustomCaseResult(
            id=case.id, name=case.name, passed=passed, expected=expected, actual=actual,
            verdicts=verdicts, fabricated=case.fabricated, fabricated_caught=caught,
        ))

    precision = true_positive / (true_positive + false_positive) if true_positive + false_positive else 1.0
    recall = true_positive / (true_positive + false_negative) if true_positive + false_negative else 1.0
    return CustomBenchmarkResult(
        total_cases=len(result_cases), passed_cases=sum(case.passed for case in result_cases),
        verdict_accuracy=verdict_correct / verdict_total if verdict_total else 1.0,
        violation_precision=precision, violation_recall=recall,
        fabricated_cases=fabricated_cases, fabricated_caught=fabricated_caught, cases=result_cases,
    )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--live', action='store_true')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args()
    result = asyncio.run(run_custom_policy_benchmark(live=args.live))
    if args.json:
        print(result.model_dump_json(indent=2))
        return
    print(
        f'cases={result.passed_cases}/{result.total_cases} '
        f'verdict_accuracy={result.verdict_accuracy:.3f} '
        f'violation_precision={result.violation_precision:.3f} '
        f'violation_recall={result.violation_recall:.3f} '
        f'fabricated_caught={result.fabricated_caught}/{result.fabricated_cases}'
    )
    if args.live:
        print('AI cases are scored by metrics, not labels, in live mode.')


if __name__ == '__main__':
    main()
