import asyncio
import json
from pathlib import Path

import pytest

from core.custom_policy_benchmark import Dataset, run_custom_policy_benchmark
from core.reliability_benchmark import run_reliability_benchmark


DATASET_PATH = Path(__file__).parents[1] / 'core' / 'data' / 'custom_policy_cases.json'


def test_replay_all_authored_labels_match():
    result = asyncio.run(run_custom_policy_benchmark())
    eligible = [case for case in result.cases if not case.known_disagreement]
    assert len(eligible) >= 30
    assert sum(case.passed for case in eligible) == len(eligible)


def test_every_fabricated_case_is_caught():
    result = asyncio.run(run_custom_policy_benchmark())
    assert result.fabricated_caught == result.fabricated_cases == 5


def test_dataset_schema_references_and_scenario_composition():
    data = Dataset.model_validate_json(DATASET_PATH.read_text())
    assert data.version == '1'
    assert len(data.cases) == 35
    assert len({case.id for case in data.cases}) == 35
    assert {policy.kind for policy in data.policies} == {'must_say', 'must_not_say', 'if_then', 'ai_judge'}
    assert sum(case.fabricated for case in data.cases) == 5
    assert sum(bool(case.expected_verdict) for case in data.cases) == 17


def test_labels_are_independent_and_exactly_shaped():
    data = Dataset.model_validate_json(DATASET_PATH.read_text())
    allowed = {'policy_id', 'category', 'status', 'turn_indices', 'missing_evidence'}
    for case in data.cases:
        assert all(set(label.model_fields_set) == allowed for label in case.expected)
        for label in case.expected:
            assert tuple(sorted(label.turn_indices)) == label.turn_indices


def test_legacy_benchmark_unchanged():
    result = run_reliability_benchmark()
    assert result.total_cases == 28
    assert result.passed_cases == 28
