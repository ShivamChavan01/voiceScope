import hashlib
import json

import pytest
from pydantic import ValidationError

from core.reliability import JUDGE_PROMPT_VERSION, Evidence, PolicyRule, _policy_finding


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


def test_confirmed_template_finding_uses_rule_severity():
    rule = PolicyRule(id='n', title='t', kind='must_not_say', text='Never promise.', severity='medium', config={'phrases': ['i promise']})
    ev = [Evidence(turn_index=0, speaker_role='agent', role_source='transcript_label', quote='I promise')]
    assert _policy_finding(rule, 'x', 'y', ev, method='template').severity == 'medium'
