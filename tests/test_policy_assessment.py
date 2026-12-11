import pytest
from core.reliability import PolicyRule


def rule(kind='ai_judge', **kw):
    values = {'id': 'r1', 'title': 'Rule', 'kind': kind, 'text': 'Be helpful'}
    values.update(kw)
    return PolicyRule(**values)


@pytest.mark.asyncio
async def test_no_ai_rules_never_calls_judge():
    from core.policy_assessment import assess_policies
    async def fail(**kwargs):
        raise AssertionError('judge called')
    await assess_policies([{'role':'agent','text':'Hello'}], [], judge_call=fail)


@pytest.mark.asyncio
async def test_ai_only_policies_assessed():
    from core.policy_assessment import assess_policies
    from llm_providers.base import CompletionResult
    async def call(**kwargs):
        return CompletionResult(content='{"verdict":"complied","citations":[]}', provider='fake', model='fake')
    result = await assess_policies([{'role':'agent','text':'Hello'}], [rule()], judge_call=call)
    assert result.status == 'assessed'
    assert result.checked_rule_ids == ['r1']


@pytest.mark.asyncio
async def test_judge_failure_keeps_template_findings():
    from core.policy_assessment import assess_policies
    policy = rule('must_say', text='Say the greeting', config={'phrases':['welcome']})
    async def fail(**kwargs): raise RuntimeError()
    result = await assess_policies([{'role':'agent','text':'Hello'}], [policy, rule()], judge_call=fail)
    assert result.findings
    assert result.checked_rule_ids == [policy.id]


def _complied():
    from llm_providers.base import CompletionResult

    async def call(**kwargs):
        return CompletionResult(content='{"verdict":"complied","citations":[]}', provider='fake', model='fake')
    return call


@pytest.mark.asyncio
async def test_non_ai_and_disabled_ai_rules_never_call_judge():
    from core.policy_assessment import assess_policies
    calls = []
    async def fail(**kwargs):
        calls.append(kwargs)
    policies = [rule('must_say', id='t', config={'phrases': ['hello']}), rule(enabled=False)]
    await assess_policies([{'role': 'agent', 'text': 'Hello'}], policies, judge_call=fail)
    assert calls == []


@pytest.mark.asyncio
async def test_ai_only_removes_false_no_policies_limitation():
    from core.policy_assessment import assess_policies
    result = await assess_policies([{'role': 'agent', 'text': 'Hello'}], [rule()], judge_call=_complied())
    assert 'No supported company policies are enabled.' not in result.limitations


@pytest.mark.asyncio
@pytest.mark.parametrize('turns', [
    [{'role': 'customer', 'text': 'Hello'}],
    [{'role': 'customer', 'text': 'Hello'}, {'role': 'agent', 'text': '   '}],
])
async def test_ai_rules_without_usable_agent_turns_stay_insufficient(turns):
    from core.policy_assessment import assess_policies
    result = await assess_policies(turns, [rule()], judge_call=_complied())
    assert result.status == 'insufficient_evidence'
    assert 'No supported company policies are enabled.' not in result.limitations
    assert 'No agent-attributed turns are available to complete policy assessment.' in result.limitations


@pytest.mark.asyncio
async def test_unusable_transcript_never_calls_judge():
    from core.policy_assessment import assess_policies
    calls = []
    async def record(**kwargs):
        calls.append(kwargs)
        raise AssertionError('judge called')
    result = await assess_policies([{'role': 'agent', 'text': '  '}], [rule()], judge_call=record)
    assert calls == []
    assert result.checked_rule_ids == []
    assert result.status == 'insufficient_evidence'


@pytest.mark.asyncio
async def test_pipeline_uses_assess_policies(monkeypatch, tmp_path):
    import core.policy_assessment
    from core.context import PipelineContext
    from core.pipeline import VoiceScopePipeline
    from core.reliability import ReliabilityReport

    monkeypatch.setenv('POLICY_DB_PATH', str(tmp_path / 'policies.db'))
    sentinel = ReliabilityReport(status='assessed', checked_rule_ids=['sentinel'])

    async def fake(turns, policies, **kwargs):
        return sentinel
    monkeypatch.setattr(core.policy_assessment, 'assess_policies', fake)
    ctx = PipelineContext(transcript_speakers=[{'role': 'agent', 'text': 'Hello'}])
    ctx = await VoiceScopePipeline.assess_reliability(object.__new__(VoiceScopePipeline), ctx)
    assert ctx.reliability['checked_rule_ids'] == ['sentinel']
