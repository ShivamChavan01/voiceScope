"""Grounded AI evaluation for plain-English policy rules."""

import asyncio
import json
import os
from typing import Awaitable, Callable

from pydantic import BaseModel

from core.grounding import Citation, verify_citations
from core.reliability import (
    Evidence, Finding, JudgeProvenance, PolicyRule, PolicySnapshot,
    JUDGE_PROMPT_VERSION, _evidence, _finding_id, _policy_finding,
)
from llm_providers.base import CompletionResult
from llm_providers.registry import ProviderRegistry

JudgeCall = Callable[..., Awaitable[CompletionResult]]
MAX_AI_RULES = 10
MAX_TRANSCRIPT_CHARS = 60_000


class JudgeOutcome(BaseModel):
    findings: list[Finding]
    checked_rule_ids: list[str]
    snapshots: list[PolicySnapshot]
    limitations: list[str]


def _prompt(rule: PolicyRule, turns: list[dict]) -> str:
    transcript = '\n'.join(f"[{i}] {t.get('role') or 'unknown'}: {t.get('text') or ''}" for i, t in enumerate(turns))
    return (f"Evaluate this call against the policy rule. Rule: {rule.text}\n"
            "Use only the transcript. Cite exact verbatim quotes from specific turns; never invent quotes. "
            "Return JSON only with this schema: {\"verdict\":\"violated|complied|not_applicable|unclear\","
            "\"citations\":[{\"turn_index\":0,\"quote\":\"exact quote\"}],\"reasoning\":\"brief explanation\"}.\n"
            f"Transcript:\n{transcript}")


async def judge_rules(turns: list[dict], rules: list[PolicyRule], *, call: JudgeCall | None = None,
                      timeout_s: float | None = None, concurrency: int = 3) -> JudgeOutcome:
    active = sorted((r for r in rules if r.enabled and r.kind == 'ai_judge'), key=lambda r: r.id)
    snapshots = [PolicySnapshot(**r.model_dump(exclude={'enabled'})) for r in active]
    findings: list[Finding] = []
    checked: list[str] = []
    limitations: list[str] = []
    if sum(len(str(t.get('text') or '')) for t in turns) > MAX_TRANSCRIPT_CHARS:
        limitations.append('AI rules were not checked: transcript exceeds the maximum supported size.')
        return JudgeOutcome(findings=findings, checked_rule_ids=checked, snapshots=snapshots, limitations=limitations)
    for rule in active[MAX_AI_RULES:]:
        limitations.append(f"AI rule '{rule.title}' was not checked: maximum of {MAX_AI_RULES} AI rules exceeded.")
    selected = active[:MAX_AI_RULES]
    timeout_s = timeout_s if timeout_s is not None else float(os.getenv('JUDGE_TIMEOUT_SECONDS', '30'))
    call = call or ProviderRegistry.call
    semaphore = asyncio.Semaphore(concurrency)

    async def evaluate(rule: PolicyRule):
        async with semaphore:
            try:
                result = await asyncio.wait_for(call(prompt=_prompt(rule, turns), temperature=0, response_format={'type': 'json_object'}), timeout=timeout_s)
                data = json.loads(result.content)
                if not isinstance(data, dict) or data.get('verdict') not in ('violated', 'complied', 'not_applicable', 'unclear'):
                    raise ValueError('unknown or missing verdict')
                if not isinstance(data.get('citations'), list):
                    raise ValueError('citations must be a list')
                citations = [Citation.model_validate(c) for c in data['citations']]
                checks = verify_citations(turns, citations)
                verified = [c for c, check in zip(citations, checks) if check.verified]
                rejected = [c.quote for c, check in zip(citations, checks) if not check.verified]
                ev = [_evidence(c.turn_index, turns[c.turn_index], c.quote) for c in verified]
                verdict = data['verdict']
                if verdict == 'violated':
                    grounded = not rejected and bool(ev) and any(e.speaker_role == 'agent' for e in ev)
                    prov = JudgeProvenance(provider=result.provider, model=result.model, prompt_version=JUDGE_PROMPT_VERSION,
                                           grounding='verified' if grounded else 'failed', rejected_quotes=rejected)
                    if grounded:
                        finding = _policy_finding(rule, rule.title, str(data.get('reasoning') or ''), ev, method='ai_judge', judge=prov)
                    else:
                        finding = Finding(id=_finding_id('unverified_claim', rule.id, ev), category='unverified_claim', status='needs_review', severity='medium', title=rule.title, explanation=str(data.get('reasoning') or ''), evidence=ev, policy_id=rule.id, missing_evidence=['grounded_quotes'], method='ai_judge', judge=prov)
                    return finding, True, None
                if verdict == 'unclear':
                    prov = JudgeProvenance(provider=result.provider, model=result.model, prompt_version=JUDGE_PROMPT_VERSION,
                                           grounding='failed' if rejected else 'verified', rejected_quotes=rejected)
                    finding = Finding(id=_finding_id('insufficient_evidence', rule.id, ev), category='insufficient_evidence', status='needs_review', severity='info', title=rule.title, explanation=str(data.get('reasoning') or ''), evidence=ev, policy_id=rule.id, method='ai_judge', judge=prov)
                    return finding, True, None
                return None, True, None
            except Exception as exc:
                reason = 'timed out' if isinstance(exc, asyncio.TimeoutError) else str(exc) or type(exc).__name__
                return None, False, f"AI rule '{rule.title}' was not checked: {reason}."

    results = await asyncio.gather(*(evaluate(r) for r in selected))
    for finding, was_checked, limitation in results:
        if finding:
            findings.append(finding)
        if limitation:
            limitations.append(limitation)
    # Preserve rule/result association even when some calls fail.
    checked = [rule.id for rule, (_, was_checked, _) in zip(selected, results) if was_checked]
    return JudgeOutcome(findings=findings, checked_rule_ids=checked, snapshots=snapshots, limitations=limitations)
