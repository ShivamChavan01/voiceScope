import pytest
from pydantic import ValidationError

from core.grounding import Citation, verify_citations


def test_exact_quote_verified():
    result = verify_citations([{'text': 'I can help with that today.', 'role': 'agent'}], [Citation(turn_index=0, quote='help with that')])
    assert result[0].verified is True
    assert result[0].reason == 'ok'


def test_case_and_curly_quote_insensitive():
    turns = [{'text': 'She said “I’ll call you”—tomorrow.', 'role': 'agent'}]
    result = verify_citations(turns, [Citation(turn_index=0, quote="i'll call you")])
    assert result[0].verified is True
    assert result[0].reason == 'ok'


def test_paraphrase_rejected():
    turns = [{'text': 'I can help with that today.', 'role': 'agent'}]
    result = verify_citations(turns, [Citation(turn_index=0, quote='I will assist you')])
    assert result[0].verified is False
    assert result[0].reason == 'quote_not_found'


def test_quote_from_other_turn_rejected():
    turns = [{'text': 'Good morning.', 'role': 'agent'}, {'text': 'I can help today.', 'role': 'agent'}]
    result = verify_citations(turns, [Citation(turn_index=0, quote='help today')])
    assert result[0].verified is False
    assert result[0].reason == 'quote_not_found'


def test_out_of_range():
    result = verify_citations([], [Citation(turn_index=0, quote='hello')])
    assert result[0].verified is False
    assert result[0].reason == 'turn_out_of_range'


def test_empty_quote():
    result = verify_citations([{'text': 'hello there', 'role': 'agent'}], [Citation(turn_index=0, quote='!')])
    assert result[0].verified is False
    assert result[0].reason == 'empty_quote'


def test_citation_index_is_strict_and_extra_fields_are_ignored():
    with pytest.raises(ValidationError):
        Citation(turn_index='1', quote='hello')
    citation = Citation.model_validate({'turn_index': 1, 'quote': 'hello', 'unused': True})
    assert citation.turn_index == 1
