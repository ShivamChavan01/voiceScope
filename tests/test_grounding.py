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


TURNS = [{'text': 'I cannot transfer you.', 'role': 'agent'}, {'text': 'Please hold on.', 'role': 'agent'}]


@pytest.mark.parametrize('index', [-1, 2])
def test_out_of_range_on_non_empty_turns(index):
    assert verify_citations(TURNS, [Citation(turn_index=index, quote='hold on')])[0].reason == 'turn_out_of_range'


@pytest.mark.parametrize('index', [True, False, 1.0])
def test_bool_and_float_turn_index_rejected(index):
    with pytest.raises(ValidationError):
        Citation(turn_index=index, quote='hold on')


def test_quote_spanning_two_turns_rejected():
    assert verify_citations(TURNS, [Citation(turn_index=0, quote='transfer you please hold')])[0].reason == 'quote_not_found'


@pytest.mark.parametrize('quote', ['not', 'annot transfer', 'transfer yo'])
def test_partial_word_quote_rejected(quote):
    assert verify_citations(TURNS, [Citation(turn_index=0, quote=quote)])[0].reason == 'quote_not_found'


@pytest.mark.parametrize('turn', [{'text': None}, {'role': 'agent'}, 'not a dict'])
def test_malformed_turn_is_not_found(turn):
    assert verify_citations([turn], [Citation(turn_index=0, quote='hold on')])[0].reason == 'quote_not_found'


def test_two_character_boundary():
    turns = [{'text': 'ok a', 'role': 'agent'}]
    assert verify_citations(turns, [Citation(turn_index=0, quote='a!')])[0].reason == 'empty_quote'
    assert verify_citations(turns, [Citation(turn_index=0, quote='ok')])[0].reason == 'ok'
