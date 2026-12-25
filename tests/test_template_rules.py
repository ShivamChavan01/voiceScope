from core.reliability import PolicyRule, evaluate_reliability
from core.template_rules import normalize_text, phrase_in


def turn(text, role='agent', role_source='transcript_label'):
    return {'text': text, 'role': role, 'role_source': role_source}


def rule(kind, config, severity='high'):
    return PolicyRule(id='custom', title='Custom policy', kind=kind, text='Custom policy text', config=config,
                      severity=severity)


def test_must_not_say_confirmed_on_labeled_agent():
    report = evaluate_reliability([turn('I promise a refund today.')], [rule('must_not_say', {'phrases': ['promise a refund']})])
    finding = report.findings[0]
    assert finding.status == 'confirmed'
    assert finding.severity == 'high'
    assert finding.evidence[0].quote == 'I promise a refund today.'
    assert finding.method == 'template'


def test_must_not_say_negated_needs_review():
    finding = evaluate_reliability([turn("I can't promise a refund today")], [rule('must_not_say', {'phrases': ['promise a refund today']})]).findings[0]
    assert finding.status == 'needs_review'
    assert 'statement_intent' in finding.missing_evidence


def test_must_not_say_curly_negation_and_quote_need_review():
    policy = rule('must_not_say', {'phrases': ['promise a refund']})
    for text in ('I can’t promise a refund today.', 'You may hear ‘promise a refund’ elsewhere.'):
        finding = evaluate_reliability([turn(text)], [policy]).findings[0]
        assert finding.status == 'needs_review', text
        assert 'statement_intent' in finding.missing_evidence


def test_must_not_say_ignores_customer_turns():
    assert evaluate_reliability([turn('I promise a refund today.', 'customer')], [rule('must_not_say', {'phrases': ['promise a refund']})]).findings == []


def test_must_not_say_inferred_role_needs_review():
    finding = evaluate_reliability([turn('I promise a refund today.', role_source='model_inference')], [rule('must_not_say', {'phrases': ['promise a refund']})]).findings[0]
    assert finding.status == 'needs_review'
    assert 'confirmed_speaker_roles' in finding.missing_evidence


def test_must_say_found_within_window():
    report = evaluate_reliability([turn('Hello.'), turn('For quality, this call is recorded.')], [rule('must_say', {'phrases': ['call is recorded'], 'within_agent_turns': 2})])
    assert report.findings == []


def test_must_say_missing_is_review_not_confirmed():
    finding = evaluate_reliability([turn('Hello.')], [rule('must_say', {'phrases': ['call is recorded']})]).findings[0]
    assert finding.category == 'policy_violation'
    assert finding.status == 'needs_review'
    assert 'absence_unprovable' in finding.missing_evidence


def test_must_say_too_few_agent_turns_insufficient():
    finding = evaluate_reliability([turn('Hello.')], [rule('must_say', {'phrases': ['call is recorded'], 'within_agent_turns': 2})]).findings[0]
    assert finding.category == 'insufficient_evidence'
    assert finding.status == 'needs_review'
    assert finding.severity == 'info'
    assert finding.missing_evidence == ['agent_turns']


def test_if_then_satisfied():
    report = evaluate_reliability([turn(''), turn('Can you help with my return?', 'customer'), turn('I can help with your return.')], [rule('if_then', {'trigger_phrases': ['help with my return'], 'required_phrases': ['help with your return'], 'within_agent_turns': 2})])
    assert report.findings == []


def test_if_then_violation_cites_trigger():
    finding = evaluate_reliability([turn('Please cancel my order.', 'customer'), turn('I can look into it.')], [rule('if_then', {'trigger_phrases': ['cancel my order'], 'required_phrases': ['confirm cancellation'], 'within_agent_turns': 1})]).findings[0]
    assert finding.category == 'policy_violation'
    assert finding.status == 'needs_review'
    assert finding.evidence[0].quote == 'Please cancel my order.'
    assert 'absence_unprovable' in finding.missing_evidence


def test_if_then_call_ends_early_insufficient():
    finding = evaluate_reliability([turn('Please cancel my order.', 'customer')], [rule('if_then', {'trigger_phrases': ['cancel my order'], 'required_phrases': ['confirm cancellation']})]).findings[0]
    assert finding.category == 'insufficient_evidence'
    assert finding.evidence[0].quote == 'Please cancel my order.'


def test_normalization_curly_quotes_and_dashes():
    assert phrase_in('I’ll refund—today', "I'll refund today")
    assert normalize_text('I’ll refund—today') == "i'll refund today"


def test_ai_judge_rules_ignored_by_sync_evaluator():
    report = evaluate_reliability([turn('Hello.')], [rule('ai_judge', {})])
    assert 'custom' not in report.checked_rule_ids
    assert all(snapshot.id != 'custom' for snapshot in report.policy_snapshots)


def test_a_quote_cannot_drop_the_sign_or_decimals_of_a_number():
    assert not phrase_in('The balance is -100 dollars.', 'balance is 100')
    assert not phrase_in('The balance is \u2212$100.', 'balance is 100')
    assert not phrase_in('That costs $1.5 today.', 'costs 1 5')
    assert not phrase_in('That costs 1.5 dollars.', 'costs 1')
    assert phrase_in('The balance is -100 dollars.', 'balance is -100')
    assert phrase_in('You owe 100.', 'owe 100')
    assert phrase_in('Call between 100-200.', '200')


def test_hindi_vowel_signs_are_part_of_the_word():
    assert not phrase_in('\u092e\u0947\u0930\u093e \u0926\u093f\u0928', '\u0926\u093e\u0928')
    assert not phrase_in('\u0915\u0940', '\u0915')
    assert phrase_in('\u092e\u0947\u0930\u093e \u0926\u093f\u0928', '\u0926\u093f\u0928')
