"""Combine deterministic and AI judged policy checks into one report."""

from core.policy_judge import JudgeCall, judge_rules
from core.reliability import PolicyRule, ReliabilityReport, evaluate_reliability


async def assess_policies(turns: list[dict], policies: list[PolicyRule], *, judge_call: JudgeCall | None = None) -> ReliabilityReport:
    report = evaluate_reliability(turns, policies)
    if not any(rule.enabled and rule.kind == 'ai_judge' for rule in policies):
        return report
    outcome = await judge_rules(turns, policies, call=judge_call)
    report.findings.extend(outcome.findings)
    report.checked_rule_ids.extend(outcome.checked_rule_ids)
    report.policy_snapshots.extend(outcome.snapshots)
    report.limitations.extend(outcome.limitations)
    if (report.status == 'insufficient_evidence'
            and 'No supported company policies are enabled.' in report.limitations
            and outcome.checked_rule_ids
            and any(turn.get('role') == 'agent' for turn in turns if isinstance(turn, dict))):
        report.status = 'assessed'
        report.limitations.remove('No supported company policies are enabled.')
    return report
