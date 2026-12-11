"""Combine deterministic and AI judged policy checks into one report."""

from core.policy_judge import JudgeCall, judge_rules
from core.reliability import PolicyRule, ReliabilityReport, evaluate_reliability

_NO_POLICIES = 'No supported company policies are enabled.'
_NO_AGENT_TURNS = 'No agent-attributed turns are available to complete policy assessment.'


def _usable(turn) -> bool:
    return isinstance(turn, dict) and isinstance(turn.get('text'), str) and bool(turn['text'].strip())


async def assess_policies(turns: list[dict], policies: list[PolicyRule], *, judge_call: JudgeCall | None = None) -> ReliabilityReport:
    report = evaluate_reliability(turns, policies)
    if not any(rule.enabled and rule.kind == 'ai_judge' for rule in policies):
        return report
    if not any(_usable(turn) for turn in turns):
        return report
    outcome = await judge_rules(turns, policies, call=judge_call)
    report.findings.extend(outcome.findings)
    report.checked_rule_ids.extend(outcome.checked_rule_ids)
    report.policy_snapshots.extend(outcome.snapshots)
    report.limitations.extend(outcome.limitations)
    if _NO_POLICIES in report.limitations:
        report.limitations.remove(_NO_POLICIES)
    has_agent_turn = any(_usable(turn) and turn.get('role') == 'agent' for turn in turns)
    if not has_agent_turn and _NO_AGENT_TURNS not in report.limitations:
        report.limitations.append(_NO_AGENT_TURNS)
    if report.status == 'insufficient_evidence' and outcome.checked_rule_ids and has_agent_turn:
        report.status = 'assessed'
    return report
