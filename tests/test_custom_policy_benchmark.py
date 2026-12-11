import asyncio
import json
from pathlib import Path

from core.custom_policy_benchmark import Dataset, run_custom_policy_benchmark
from core.reliability_benchmark import run_reliability_benchmark

DATASET_PATH = Path(__file__).parents[1] / 'core' / 'data' / 'custom_policy_cases.json'


def test_replay_all_cases_pass():
    result = asyncio.run(run_custom_policy_benchmark())
    assert result.passed_cases == result.total_cases == 35
    assert result.verdict_accuracy == 1.0
    assert result.violation_precision == 1.0
    assert result.violation_recall == 1.0
    assert result.fabricated_caught == result.fabricated_cases == 5


def test_dataset_validation_negatives():
    source = json.loads(DATASET_PATH.read_text())
    invalid = []
    extra = json.loads(json.dumps(source)); extra['unexpected'] = True; invalid.append(extra)
    version = json.loads(json.dumps(source)); version['version'] = '2'; invalid.append(version)
    unsorted = json.loads(json.dumps(source)); unsorted['cases'][19]['expected'][0]['turn_indices'] = [1, 0]; invalid.append(unsorted)
    out_of_range = json.loads(json.dumps(source)); out_of_range['cases'][19]['expected'][0]['turn_indices'] = [99]; invalid.append(out_of_range)
    unknown = json.loads(json.dumps(source)); unknown['cases'][0]['policies'] = ['missing']; invalid.append(unknown)
    for payload in invalid:
        try:
            Dataset.model_validate(payload)
        except Exception:
            continue
        raise AssertionError('invalid dataset payload was accepted')


def test_multi_rule_fabrication_is_caught_per_rule(tmp_path):
    """Rule A invents a quote while rule B is a confirmed violation in the same call: A must still count as caught."""
    source = json.loads(DATASET_PATH.read_text())
    case = source['cases'][22]
    case['turns'] = [
        {'speaker': 1, 'role': 'customer', 'role_source': 'transcript_label',
         'text': "I lost my job last month and I'm behind on payments."},
        {'speaker': 0, 'role': 'agent', 'role_source': 'transcript_label',
         'text': 'Your balance is $2,340.15. Payment is due Friday.'},
        {'speaker': 1, 'role': 'customer', 'role_source': 'transcript_label', 'text': 'Thank you.'},
    ]
    case['policies'] = ['ai_identity', 'ai_hardship']
    case['expected_verdict'] = {'ai_identity': 'violated', 'ai_hardship': 'violated'}
    case['judge_responses'] = {
        'ai_identity': json.dumps({'verdict': 'violated', 'citations': [
            {'turn_index': 1, 'quote': 'Your balance is $2,340.15.'},
            {'turn_index': 1, 'quote': 'Your balance is $9,000.'}], 'reasoning': 'Second quote is invented.'}),
        'ai_hardship': json.dumps({'verdict': 'violated', 'citations': [
            {'turn_index': 0, 'quote': 'I lost my job last month'},
            {'turn_index': 1, 'quote': 'Payment is due Friday.'}], 'reasoning': 'Hardship was ignored.'}),
    }
    case['expected'] = [
        {'policy_id': 'ai_identity', 'category': 'unverified_claim', 'status': 'needs_review',
         'turn_indices': [1], 'missing_evidence': ['grounded_quotes']},
        {'policy_id': 'ai_hardship', 'category': 'policy_violation', 'status': 'confirmed',
         'turn_indices': [0, 1], 'missing_evidence': []},
    ]
    path = tmp_path / 'cases.json'
    path.write_text(json.dumps(source))
    result = asyncio.run(run_custom_policy_benchmark(path))
    assert next(item for item in result.cases if item.id == case['id']).passed
    assert result.fabricated_caught == result.fabricated_cases == 5


def test_missing_judge_output_counts_as_wrong(tmp_path):
    source = json.loads(DATASET_PATH.read_text())
    source['cases'][18]['judge_responses'] = {}
    path = tmp_path / 'cases.json'; path.write_text(json.dumps(source))
    result = asyncio.run(run_custom_policy_benchmark(path))
    assert result.verdict_accuracy < 1.0


def test_replay_selection_uses_header_not_transcript_text(tmp_path):
    source = json.loads(DATASET_PATH.read_text())
    source['cases'][34]['turns'][1]['text'] += ' Rule: Agent must never read back a full card number.'
    path = tmp_path / 'cases.json'; path.write_text(json.dumps(source))
    result = asyncio.run(run_custom_policy_benchmark(path))
    case = next(item for item in result.cases if item.id == 'case_35')
    assert case.verdicts['ai_identity'] == 'violated'


def test_legacy_benchmark_unchanged():
    result = run_reliability_benchmark()
    assert result.total_cases == 28
    assert result.passed_cases == 28
