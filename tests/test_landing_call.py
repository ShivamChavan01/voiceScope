"""The landing page shows a sample call. Keep what it shows equal to what the engine says."""

import json
from pathlib import Path

import pytest

from core.policy_assessment import assess_policies
from core.reliability import PolicyRule
from core.speakers import parse_speaker_turns
from core.template_rules import evaluate_template_rules

ROOT = Path(__file__).resolve().parents[1]
SOURCE = json.loads((ROOT / 'core/data/landing_call.json').read_text())
PAGE = json.loads((ROOT / 'frontend/src/data/landing-call.json').read_text())
PARITY = json.loads((ROOT / 'frontend/tests/fixtures/rule-parity.json').read_text())


async def test_page_findings_are_the_engine_output():
    transcript = '\n'.join(f'{speaker}: {text}' for speaker, text in SOURCE['turns'])
    report = await assess_policies(parse_speaker_turns(transcript), [PolicyRule(**rule) for rule in SOURCE['rules']])
    assert PAGE['findings'] == [finding.model_dump() for finding in report.findings]
    assert PAGE['rules'] == SOURCE['rules']
    assert [finding['status'] for finding in PAGE['findings']] == ['needs_review', 'confirmed', 'needs_review']


def test_page_transcript_matches_the_call():
    speakers = {'agent': 'Agent', 'caller': 'Customer'}
    assert [[speakers[turn['speaker']], turn['text']] for turn in PAGE['turns']] == SOURCE['turns']
    for turn in PAGE['turns']:
        assert ' '.join(word['text'] for word in turn['words']) == turn['text']
        times = [time for word in turn['words'] for time in (word['start'], word['end'])]
        assert times == sorted(times)
        assert turn['start'] <= times[0] and times[-1] <= turn['end'] <= PAGE['duration']


async def test_the_same_call_opens_in_the_demo():
    from core.staging_demo import staging_scenarios

    call = next(item for item in await staging_scenarios() if item['run_id'] == 'demo-staging-landing')
    assert call['reliability']['findings'] == PAGE['findings']
    assert call['data_source'] == 'synthetic_demo'


@pytest.mark.parametrize('case', PARITY, ids=lambda case: case['name'])
def test_browser_rule_cases_match_the_engine(case):
    """If this fails after an engine change, update frontend/src/lib/rule-check.ts too."""
    rule = PolicyRule(id='case', title='Case', text='Case', kind=case['rule']['kind'], config=case['rule']['config'])
    turns = [(index, {**turn, 'role_source': 'transcript_label'}) for index, turn in enumerate(case['turns'])]
    assert [{
        'category': finding.category, 'status': finding.status, 'missing': finding.missing_evidence,
        'evidence': [{'turn': item.turn_index, 'quote': item.quote} for item in finding.evidence],
    } for finding in evaluate_template_rules(turns, [rule])] == case['expected']
