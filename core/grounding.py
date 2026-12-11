"""Mechanical verification that cited quotes occur in their cited turns."""

from typing import Literal

from pydantic import BaseModel, ConfigDict

from core.template_rules import normalize_text, phrase_in


class Citation(BaseModel):
    model_config = ConfigDict(strict=True, extra='ignore')

    turn_index: int
    quote: str


class CitationCheck(BaseModel):
    citation: Citation
    verified: bool
    reason: Literal['ok', 'turn_out_of_range', 'empty_quote', 'quote_not_found']


def _turn_text(turn) -> str:
    text = turn.get('text') if isinstance(turn, dict) else None
    return text if isinstance(text, str) else ''


def verify_citations(turns: list[dict], citations: list[Citation]) -> list[CitationCheck]:
    """Check each quote against only the transcript turn named by its citation."""
    checks = []
    for citation in citations:
        if citation.turn_index < 0 or citation.turn_index >= len(turns):
            reason = 'turn_out_of_range'
        else:
            quote = normalize_text(citation.quote)
            if len(quote) < 2:
                reason = 'empty_quote'
            elif phrase_in(_turn_text(turns[citation.turn_index]), quote):
                reason = 'ok'
            else:
                reason = 'quote_not_found'
        checks.append(CitationCheck(citation=citation, verified=reason == 'ok', reason=reason))
    return checks
