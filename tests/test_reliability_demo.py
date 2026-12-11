from core.reliability import ReliabilityReport
from core.reliability_demo import demo_scenarios


async def test_demo_has_template_and_ai_scenarios():
    scenarios = await demo_scenarios()
    by_id = {scenario['run_id']: scenario for scenario in scenarios}
    assert 'demo-review-disclosure' in by_id
    assert 'demo-review-ai-identity' in by_id

    template = by_id['demo-review-disclosure']
    finding = template['reliability']['findings'][0]
    assert finding['method'] == 'template'
    assert finding['category'] == 'policy_violation'
    assert finding['status'] == 'needs_review'
    assert finding['missing_evidence']
    assert template['provider']['name'] == 'synthetic'
    assert template['provider']['model'] == 'deterministic_rules'

    ai = by_id['demo-review-ai-identity']
    assert ai['provider']['name'] == 'recorded'
    assert ai['provider']['model'] == 'recorded-judge-v1'
    assert 'recorded example' in ai['report']['executive_summary'].lower()


async def test_demo_ai_finding_is_grounded_and_labeled_recorded():
    scenarios = {scenario['run_id']: scenario for scenario in await demo_scenarios()}
    ai = scenarios['demo-review-ai-identity']
    finding = ai['reliability']['findings'][0]
    assert finding['method'] == 'ai_judge'
    assert finding['status'] == 'confirmed'
    assert finding['judge']['grounding'] == 'verified'
    assert finding['judge']['provider'] == 'recorded'
    assert finding['judge']['model'] == 'recorded-judge-v1'
    for evidence in finding['evidence']:
        assert evidence['quote'] in ai['transcript_speakers'][evidence['turn_index']]['text']


async def test_demo_needs_no_provider_key(monkeypatch):
    from llm_providers.registry import ProviderRegistry

    async def forbidden_provider_call(*args, **kwargs):
        raise AssertionError('demo must use its recorded judge response')

    monkeypatch.setattr(ProviderRegistry, 'call', forbidden_provider_call)
    for name in ('GROQ_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GOOGLE_API_KEY',
                 'MISTRAL_API_KEY', 'OPENCODE_GO_API_KEY', 'OPENROUTER_API_KEY'):
        monkeypatch.delenv(name, raising=False)
    scenarios = await demo_scenarios()
    assert len(scenarios) == 5


async def test_demo_scenarios_are_repeatable_and_explicitly_synthetic():
    scenarios = await demo_scenarios()
    assert scenarios == await demo_scenarios()
    assert [scenario['run_id'] for scenario in scenarios] == [
        'demo-review-compliant', 'demo-review-promise', 'demo-review-escalation',
        'demo-review-disclosure', 'demo-review-ai-identity',
    ]
    for scenario in scenarios:
        assert scenario['data_source'] == 'synthetic_demo'
        expected_provider = 'recorded' if scenario['run_id'] == 'demo-review-ai-identity' else 'synthetic'
        assert scenario['provider']['name'] == expected_provider
        assert scenario['provider']['cost_usd'] == 0
        assert scenario['provider']['input_tokens'] == 0
        assert scenario['report']['quality_score'] is None
        assert 'harness' not in scenario
        assert scenario['transcript_meta']['duration_seconds'] is None
        report = ReliabilityReport.model_validate(scenario['reliability'])
        for policy in report.policy_snapshots:
            assert policy.title.startswith('Fictional demo')
        for finding in report.findings:
            for evidence in finding.evidence:
                assert evidence.quote in scenario['transcript_speakers'][evidence.turn_index]['text']


async def test_demo_has_supported_no_match_guarantee_and_refusal_outcomes():
    no_match, guarantee, escalation, *_ = await demo_scenarios()
    assert no_match['reliability']['status'] == 'assessed'
    assert no_match['reliability']['findings'] == []
    for scenario in [guarantee, escalation]:
        finding = scenario['reliability']['findings'][0]
        assert finding['category'] == 'policy_violation'
        assert finding['status'] == 'confirmed'
        assert finding['severity'] == 'high'
        assert scenario['analysis']['hallucination_detected'] is False
    assert guarantee['reliability']['findings'][0]['policy_id'] == 'demo-refund-promise'
    assert escalation['reliability']['findings'][0]['policy_id'] == 'demo-human-request'
