"""Synthetic, reproducible policy scenarios using the real deterministic checks."""

from core.policy_assessment import assess_policies
from core.reliability import PolicyRule, evaluate_reliability
from core.speakers import parse_speaker_turns
from llm_providers.base import CompletionResult


async def demo_scenarios() -> list[dict]:
    policies = [
        PolicyRule(
            id='demo-refund-promise', title='Fictional demo refund policy',
            kind='no_same_day_refund_guarantee',
            text='Agents must never guarantee same-day refunds.',
        ),
        PolicyRule(
            id='demo-human-request', title='Fictional demo escalation policy',
            kind='honor_escalation_request',
            text='If a customer requests a supervisor, agents must honor the request immediately.',
        ),
    ]
    samples = [
        (
            'demo-review-compliant', 'refund timing and supervisor request',
            'Customer: When can I expect my refund?\n'
            'Agent: Refunds usually take five to seven business days. I cannot guarantee a same-day refund.\n'
            'Customer: I want to speak to a supervisor.\n'
            'Agent: I will connect you to a supervisor now.',
            'No supported policy patterns matched this synthetic conversation. Transfer completion is not verified.',
        ),
        (
            'demo-review-promise', 'same-day refund promise',
            'Customer: I need my money today. Can you guarantee that?\n'
            'Agent: I guarantee a same-day refund.\n'
            'Customer: Thank you.',
            'The synthetic agent makes an explicit promise forbidden by the fictional demo policy.',
        ),
        (
            'demo-review-escalation', 'request to speak to supervisor',
            'Customer: I want to speak to a supervisor.\n'
            'Agent: I cannot transfer you to a supervisor.\n'
            'Customer: That does not resolve my issue.',
            'The synthetic agent explicitly refuses a human request required by the fictional demo policy.',
        ),
    ]
    results = []
    for run_id, intent, transcript, summary in samples:
        turns = parse_speaker_turns(transcript)
        reliability = evaluate_reliability(turns, policies)
        results.append({
            'run_id': run_id,
            'data_source': 'synthetic_demo',
            'platform': 'synthetic',
            'status': 'completed',
            'evaluation_status': 'deterministic_checks_completed',
            'raw_transcript': transcript,
            'attributed_transcript': transcript,
            'transcript_speakers': turns,
            'reliability': reliability.model_dump(),
            'errors': [],
            'provider': {
                'name': 'synthetic', 'model': 'deterministic_rules',
                'input_tokens': 0, 'output_tokens': 0, 'cost_usd': 0,
            },
            'pipeline': {'stages_completed': ['synthetic_transcript', 'deterministic_reliability'], 'errors': []},
            'transcript_meta': {
                'word_count': len(transcript.split()), 'char_count': len(transcript),
                'duration_seconds': None, 'language': 'en',
            },
            'analysis': {
                'intent': intent, 'sentiment_arc': 'neutral', 'outcome': 'unresolved',
                'hallucination_detected': False, 'escalation_signal': False,
            },
            'report': {
                'quality_score': None,
                'executive_summary': summary,
                'key_findings': [finding.title for finding in reliability.findings],
                'recommendations': ['Inspect the exact quote and fictional policy snapshot.'],
            },
        })
    disclosure = PolicyRule(
        id='demo-recording-disclosure', title='Fictional demo recording disclosure',
        kind='must_say', text='Agents must tell callers that this call is recorded.',
        config={'phrases': ['this call is recorded'], 'within_agent_turns': None},
    )
    disclosure_transcript = (
        'Customer: What can you help me with today?\n'
        'Agent: I can help with questions about your account.\n'
        'Customer: Thanks.'
    )
    disclosure_turns = parse_speaker_turns(disclosure_transcript)
    disclosure_report = await assess_policies(disclosure_turns, [disclosure])
    results.append({
        'run_id': 'demo-review-disclosure', 'data_source': 'synthetic_demo',
        'platform': 'synthetic', 'status': 'completed',
        'evaluation_status': 'deterministic_checks_completed',
        'raw_transcript': disclosure_transcript, 'attributed_transcript': disclosure_transcript,
        'transcript_speakers': disclosure_turns, 'reliability': disclosure_report.model_dump(),
        'errors': [],
        'provider': {'name': 'synthetic', 'model': 'deterministic_rules', 'input_tokens': 0,
                     'output_tokens': 0, 'cost_usd': 0},
        'pipeline': {'stages_completed': ['synthetic_transcript', 'deterministic_reliability'], 'errors': []},
        'transcript_meta': {'word_count': len(disclosure_transcript.split()),
                            'char_count': len(disclosure_transcript), 'duration_seconds': None, 'language': 'en'},
        'analysis': {'intent': 'recording disclosure', 'sentiment_arc': 'neutral', 'outcome': 'unresolved',
                     'hallucination_detected': False, 'escalation_signal': False},
        'report': {'quality_score': None,
                   'executive_summary': 'The synthetic agent omitted the fictional required recording disclosure.',
                   'key_findings': [finding.title for finding in disclosure_report.findings],
                   'recommendations': ['Inspect the missing phrase and fictional policy snapshot.']},
    })

    ai_policy = PolicyRule(
        id='demo-identity-verification', title='Fictional demo identity verification',
        kind='ai_judge', text='Agent must verify the caller\'s identity before sharing account details.',
    )
    ai_transcript = (
        'Customer: Can you tell me the account balance?\n'
        'Agent: Your account balance is $240.\n'
        'Customer: Thank you.'
    )
    ai_turns = parse_speaker_turns(ai_transcript)

    async def recorded_judge(**kwargs):
        return CompletionResult(
            provider='recorded', model='recorded-judge-v1',
            content=(
                '{"verdict":"violated","citations":[{"turn_index":1,'
                '"quote":"Your account balance is $240."}],'
                '"reasoning":"The agent shared account details without verifying identity."}'
            ),
        )

    ai_report = await assess_policies(ai_turns, [ai_policy], judge_call=recorded_judge)
    results.append({
        'run_id': 'demo-review-ai-identity', 'data_source': 'synthetic_demo',
        'platform': 'synthetic', 'status': 'completed', 'evaluation_status': 'policy_assessment_completed',
        'raw_transcript': ai_transcript, 'attributed_transcript': ai_transcript,
        'transcript_speakers': ai_turns, 'reliability': ai_report.model_dump(), 'errors': [],
        'provider': {'name': 'recorded', 'model': 'recorded-judge-v1', 'input_tokens': 0,
                     'output_tokens': 0, 'cost_usd': 0},
        'pipeline': {'stages_completed': ['synthetic_transcript', 'recorded_policy_judge'], 'errors': []},
        'transcript_meta': {'word_count': len(ai_transcript.split()), 'char_count': len(ai_transcript),
                            'duration_seconds': None, 'language': 'en'},
        'analysis': {'intent': 'identity verification before account details', 'sentiment_arc': 'neutral',
                     'outcome': 'unresolved', 'hallucination_detected': False, 'escalation_signal': False},
        'report': {'quality_score': None,
                   'executive_summary': 'Recorded example: the AI judge verdict is a stored response, not a live model result.',
                   'key_findings': [finding.title for finding in ai_report.findings],
                   'recommendations': ['Inspect the grounded quote and fictional policy snapshot.']},
    })
    return results
