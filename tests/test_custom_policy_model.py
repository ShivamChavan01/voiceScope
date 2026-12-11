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


from core.reliability import (  # noqa: E402
    AiJudgeConfig, IfThenConfig, JudgeProvenance, MustNotSayConfig, MustSayConfig, PolicySnapshot,
)

LEGACY_TEXT = 'Agents must never guarantee same-day refunds.'


@pytest.mark.parametrize('phrases', [(), ('',), ('a', 'A'), ('x',) * 25, {'a'} | {str(i) for i in range(25)}])
def test_non_list_phrase_iterables_are_validated(phrases):
    with pytest.raises(ValidationError):
        MustSayConfig(phrases=phrases)
    with pytest.raises(ValidationError):
        MustNotSayConfig(phrases=phrases)


def test_tuple_phrases_valid_are_accepted():
    assert MustSayConfig(phrases=(' a ', 'b')).phrases == ['a', 'b']


def test_if_then_config_defaults_and_bounds():
    cfg = IfThenConfig(trigger_phrases=['refund'], required_phrases=['ticket'])
    assert cfg.within_agent_turns == 2
    for n in (1, 10):
        assert IfThenConfig(trigger_phrases=['a'], required_phrases=['b'], within_agent_turns=n).within_agent_turns == n
    for n in (0, 11):
        with pytest.raises(ValidationError):
            IfThenConfig(trigger_phrases=['a'], required_phrases=['b'], within_agent_turns=n)
    with pytest.raises(ValidationError):
        IfThenConfig(trigger_phrases=[], required_phrases=['b'])
    with pytest.raises(ValidationError):
        IfThenConfig(trigger_phrases=['a'], required_phrases=['B', 'b'])


def test_ai_judge_config_forbids_extra():
    AiJudgeConfig()
    with pytest.raises(ValidationError):
        AiJudgeConfig(foo=1)
    with pytest.raises(ValidationError):
        PolicyRule(id='j', title='t', kind='ai_judge', text='Judge it.', config={'foo': 1})


def test_must_say_within_agent_turns_bounds():
    assert MustSayConfig(phrases=['a']).within_agent_turns is None
    for n in (1, 50):
        assert MustSayConfig(phrases=['a'], within_agent_turns=n).within_agent_turns == n
    for n in (0, 51):
        with pytest.raises(ValidationError):
            MustSayConfig(phrases=['a'], within_agent_turns=n)


def test_phrase_upper_limits():
    assert len(MustNotSayConfig(phrases=[str(i) for i in range(20)]).phrases) == 20
    with pytest.raises(ValidationError):
        MustNotSayConfig(phrases=[str(i) for i in range(21)])
    assert MustNotSayConfig(phrases=['a' * 200]).phrases == ['a' * 200]
    with pytest.raises(ValidationError):
        MustNotSayConfig(phrases=['a' * 201])


def test_stripped_phrases_stored_in_rule_config():
    rule = PolicyRule(id='s', title='t', kind='must_say', text='Say it.', config={'phrases': ['  hi there  ']})
    assert rule.config == {'phrases': ['hi there'], 'within_agent_turns': None}


def test_non_legacy_text_rules():
    with pytest.raises(ValidationError):
        PolicyRule(id='w', title='t', kind='must_say', text='   ', config={'phrases': ['a']})
    rule = PolicyRule(id='f', title='t', kind='ai_judge', text='Be polite, whatever that means to you.')
    assert rule.config == {}


def test_snapshot_carries_config_and_severity():
    rule = PolicyRule(id='s', title='t', kind='must_not_say', text='No.', severity='medium', config={'phrases': ['x']})
    snap = PolicySnapshot(**rule.model_dump(exclude={'enabled'}))
    assert snap.config == {'phrases': ['x']} and snap.severity == 'medium'
    legacy = PolicySnapshot(id='a', title='t', kind='honor_escalation_request', text='x', version='v')
    assert legacy.config == {} and legacy.severity == 'high'


def test_judge_provenance_defaults():
    j = JudgeProvenance(provider='p', model='m', prompt_version='judge-v1', grounding='verified')
    assert j.rejected_quotes == []
    with pytest.raises(ValidationError):
        JudgeProvenance(provider='p', model='m', prompt_version='v', grounding='maybe')


def test_confirmed_legacy_finding_is_high_even_with_medium_severity():
    rule = PolicyRule(id='r', title='t', kind='no_same_day_refund_guarantee', text=LEGACY_TEXT, severity='medium')
    ev = [Evidence(turn_index=0, speaker_role='agent', role_source='transcript_label', quote='q')]
    f = _policy_finding(rule, 'x', 'y', ev)
    assert f.status == 'confirmed' and f.severity == 'high' and f.method == 'deterministic' and f.judge is None
