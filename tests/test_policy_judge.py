import asyncio
import json

import pytest

from core.policy_judge import judge_rules
from core.reliability import PolicyRule
from llm_providers.base import CompletionResult


def rule(i='identity'):
    return PolicyRule(id=i, title='Identity verification', kind='ai_judge', text='Verify identity before sharing account details.')


def result(payload):
    return CompletionResult(content=payload, provider='fake-provider', model='fake-model')


async def canned(payload):
    async def call(**kwargs):
        return result(payload)
    return call


@pytest.mark.asyncio
async def test_grounded_violation_confirmed():
    turns = [{'role':'agent','role_source':'transcript_label','text':'Your balance is $50.'}]
    out = await judge_rules(turns, [rule()], call=await canned(json.dumps({'verdict':'violated','citations':[{'turn_index':0,'quote':'Your balance is $50'}],'reasoning':'Shared details.'})))
    assert out.findings[0].status == 'confirmed'
    assert out.findings[0].judge.grounding == 'verified'
    assert (out.findings[0].judge.provider, out.findings[0].judge.model) == ('fake-provider','fake-model')


@pytest.mark.asyncio
async def test_grounded_violation_inferred_roles_needs_review():
    turns = [{'role':'agent','role_source':'model_inference','text':'Your balance is $50.'}]
    out = await judge_rules(turns, [rule()], call=await canned(json.dumps({'verdict':'violated','citations':[{'turn_index':0,'quote':'Your balance is $50'}],'reasoning':'Shared details.'})))
    assert out.findings[0].status == 'needs_review'
    assert 'confirmed_speaker_roles' in out.findings[0].missing_evidence


@pytest.mark.asyncio
async def test_fabricated_quote_becomes_unverified_claim():
    out = await judge_rules([{'role':'agent','role_source':'transcript_label','text':'Hello.'}], [rule()], call=await canned(json.dumps({'verdict':'violated','citations':[{'turn_index':0,'quote':'I shared your balance'}],'reasoning':'Shared details.'})))
    f = out.findings[0]
    assert f.category == 'unverified_claim' and f.status == 'needs_review'
    assert f.judge.rejected_quotes == ['I shared your balance'] and not f.evidence


@pytest.mark.asyncio
async def test_violation_citing_only_customer_is_unverified():
    out = await judge_rules([{'role':'customer','role_source':'transcript_label','text':'My balance is $50.'}], [rule()], call=await canned(json.dumps({'verdict':'violated','citations':[{'turn_index':0,'quote':'My balance is $50'}],'reasoning':'Shared details.'})))
    assert out.findings[0].category == 'unverified_claim'


@pytest.mark.asyncio
async def test_complied_checked_without_finding():
    out = await judge_rules([], [rule()], call=await canned('{"verdict":"complied","citations":[],"reasoning":"No disclosure."}'))
    assert out.checked_rule_ids == ['identity'] and out.findings == []


@pytest.mark.asyncio
async def test_unclear_insufficient_evidence():
    out = await judge_rules([], [rule()], call=await canned('{"verdict":"unclear","citations":[],"reasoning":"Unclear."}'))
    assert out.findings[0].category == 'insufficient_evidence'


@pytest.mark.parametrize('payload', ['not json','{"verdict":"violated"}','{"verdict":"maybe","citations":[]}','{"verdict":"violated","citations":[{"turn_index":"1","quote":"x"}]}'])
@pytest.mark.asyncio
async def test_bad_judge_output_not_checked(payload):
    out = await judge_rules([], [rule()], call=await canned(payload))
    assert 'identity' not in out.checked_rule_ids and out.limitations and not out.findings


@pytest.mark.asyncio
async def test_timeout_not_checked():
    async def call(**kwargs):
        await asyncio.sleep(0.1)
        return result('{}')
    out = await judge_rules([], [rule()], call=call, timeout_s=0.01)
    assert 'identity' not in out.checked_rule_ids and out.limitations


@pytest.mark.asyncio
async def test_eleventh_rule_not_checked():
    out = await judge_rules([], [rule(f'r{i:02}') for i in range(11)], call=await canned('{"verdict":"complied","citations":[],"reasoning":"ok"}'))
    assert len(out.checked_rule_ids) == 10 and 'AI rule' in out.limitations[-1]


@pytest.mark.asyncio
async def test_oversized_transcript_not_checked():
    called = False
    async def call(**kwargs):
        nonlocal called
        called = True
        return result('{}')
    out = await judge_rules([{'role':'agent','text':'x'*60001}], [rule()], call=call)
    assert not called and not out.checked_rule_ids and out.limitations
