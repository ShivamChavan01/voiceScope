"""Deterministic evaluation for phrase-based custom policy rules."""

import re
import unicodedata

from core.reliability import (
    Finding,
    IfThenConfig,
    MustNotSayConfig,
    MustSayConfig,
    PolicyRule,
    _NEGATED_OR_REPORTED,
    _QUOTED,
    _evidence,
    _finding_id,
    _policy_finding,
    _sentences,
)


_QUOTE_TRANSLATION = str.maketrans({
    '‘': "'", '’': "'", '‚': "'", '‛': "'",
    '“': '"', '”': '"', '„': '"', '‟': '"',
})
_DASHES = re.compile(r'[\u2010-\u2015]+')
# A sign or a decimal point changes the number, so "-100" and "1.5" keep theirs.
_SIGNED_CURRENCY = re.compile(r'-[$€£¥₹](?=\d)')
_MEANINGFUL = re.compile(r'(?<!\w)-(?=\d)|(?<=\d)[.,](?=\d)')


def _is_word(char: str) -> bool:
    # Combining marks count: Hindi vowel signs are part of the word, not punctuation.
    return char.isalnum() or char == '_' or unicodedata.category(char)[0] == 'M'


def normalize_text(text: str) -> str:
    text = unicodedata.normalize('NFKC', text).translate(_QUOTE_TRANSLATION)
    text = _DASHES.sub(' ', text.replace('\u2212', '-')).lower()
    text = _SIGNED_CURRENCY.sub('-', text)
    keep = {match.start() for match in _MEANINGFUL.finditer(text)}
    return ' '.join(''.join(
        char if index in keep or _is_word(char) or char.isspace() or char == "'" else ' '
        for index, char in enumerate(text)
    ).split())


def phrase_in(text: str, phrase: str) -> bool:
    normalized_text = normalize_text(text)
    normalized_phrase = normalize_text(phrase)
    if not normalized_phrase:
        return False
    start = normalized_text.find(normalized_phrase)
    while start >= 0:
        before = normalized_text[:start]
        after = normalized_text[start + len(normalized_phrase):]
        # A match may not start or end inside a word, or cut the sign or decimals off a number.
        cut_start = before and (_is_word(before[-1]) or (
            normalized_phrase[0].isdigit() and (before[-1] == '-' or re.search(r'\d[.,]$', before))))
        cut_end = after and (_is_word(after[0]) or (
            normalized_phrase[-1].isdigit() and re.match(r'[.,]\d', after)))
        if not cut_start and not cut_end:
            return True
        start = normalized_text.find(normalized_phrase, start + 1)
    return False


def _template_finding(rule: PolicyRule, title: str, explanation: str, evidence: list,
                      missing: list[str] | None = None) -> Finding:
    return _policy_finding(rule, title, explanation, evidence, missing, method='template')


def _must_say(rule: PolicyRule, config: MustSayConfig, valid_turns: list[tuple[int, dict]]) -> list[Finding]:
    agents = [(index, turn) for index, turn in valid_turns if turn.get('role') == 'agent']
    window = agents if config.within_agent_turns is None else agents[:config.within_agent_turns]
    if any(phrase_in(turn['text'], phrase) for _, turn in window for phrase in config.phrases):
        return []
    if not agents or (config.within_agent_turns is not None and len(agents) < config.within_agent_turns):
        evidence = [_evidence(index, turn, turn['text']) for index, turn in window]
        return [Finding(
            id=_finding_id(rule.kind, rule.id, evidence), category='insufficient_evidence', status='needs_review',
            severity='info', title=rule.title,
            explanation='There are too few agent turns to determine whether the required phrase was said.',
            evidence=evidence, policy_id=rule.id, missing_evidence=['agent_turns'], method='template',
        )]
    return [Finding(
        id=_finding_id(rule.kind, rule.id, []), category='policy_violation', status='needs_review', severity='medium',
        title=rule.title, explanation='The required phrase was not found in the configured agent-turn window. Transcript absence cannot prove it was not said.',
        evidence=[], policy_id=rule.id, missing_evidence=['absence_unprovable'], method='template',
    )]


def _must_not_say(rule: PolicyRule, config: MustNotSayConfig, valid_turns: list[tuple[int, dict]]) -> list[Finding]:
    findings = []
    for index, turn in valid_turns:
        if turn.get('role') not in ('agent', 'unknown', None):
            continue
        for sentence in _sentences(turn['text']):
            if not any(phrase_in(sentence, phrase) for phrase in config.phrases):
                continue
            straight = sentence.translate(_QUOTE_TRANSLATION)
            uncertain = bool(_NEGATED_OR_REPORTED.search(straight) or _QUOTED.search(straight))
            findings.append(_template_finding(
                rule, rule.title, 'A configured prohibited phrase appears in this sentence.',
                [_evidence(index, turn, sentence)], ['statement_intent'] if uncertain else None,
            ))
    return findings


def _if_then(rule: PolicyRule, config: IfThenConfig, valid_turns: list[tuple[int, dict]]) -> list[Finding]:
    findings = []
    for position, (trigger_index, trigger_turn) in enumerate(valid_turns):
        if trigger_turn.get('role') != 'customer':
            continue
        for sentence in _sentences(trigger_turn['text']):
            if not any(phrase_in(sentence, phrase) for phrase in config.trigger_phrases):
                continue
            trigger_evidence = _evidence(trigger_index, trigger_turn, sentence)
            following = [
                (index, turn) for index, turn in valid_turns[position + 1:]
                if index > trigger_index and turn.get('role') == 'agent'
            ]
            window = following[:config.within_agent_turns]
            if any(phrase_in(turn['text'], phrase) for _, turn in window for phrase in config.required_phrases):
                continue
            if len(window) < config.within_agent_turns:
                findings.append(Finding(
                    id=_finding_id(rule.kind, rule.id, [trigger_evidence]), category='insufficient_evidence',
                    status='needs_review', severity='info', title=rule.title,
                    explanation='The call ended before enough agent turns followed the customer trigger.',
                    evidence=[trigger_evidence], policy_id=rule.id, missing_evidence=['agent_turns'], method='template',
                ))
            else:
                findings.append(_template_finding(
                    rule, rule.title, 'The customer trigger occurred, but the required phrase was not found in the configured agent-turn window.',
                    [trigger_evidence], ['absence_unprovable'],
                ))
    return findings


def evaluate_template_rules(valid_turns: list[tuple[int, dict]], rules: list[PolicyRule]) -> list[Finding]:
    findings: list[Finding] = []
    for rule in rules:
        if not rule.enabled:
            continue
        config = rule.typed_config()
        if rule.kind == 'must_say' and isinstance(config, MustSayConfig):
            findings.extend(_must_say(rule, config, valid_turns))
        elif rule.kind == 'must_not_say' and isinstance(config, MustNotSayConfig):
            findings.extend(_must_not_say(rule, config, valid_turns))
        elif rule.kind == 'if_then' and isinstance(config, IfThenConfig):
            findings.extend(_if_then(rule, config, valid_turns))
    return findings
