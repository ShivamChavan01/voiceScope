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
