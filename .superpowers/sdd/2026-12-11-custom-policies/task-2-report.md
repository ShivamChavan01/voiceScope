# Task 2: Deterministic template rule evaluation

## What I built

- Added `core/template_rules.py` with NFKC/case normalization, curly quote and dash handling, punctuation cleanup, and word-boundary phrase matching.
- Implemented `must_not_say` sentence findings for agent, unknown, or unattributed turns. Negated or quoted/reported matches request `statement_intent` review; finding attribution continues through `_policy_finding`.
- Implemented `must_say` window checks and review-only absence findings, including insufficient-evidence results when the configured agent-turn window is incomplete.
- Implemented `if_then` customer trigger checks against the next configured number of agent turns, with trigger evidence and early-call insufficient-evidence findings.
- Wired template findings into `evaluate_reliability` lazily. Synchronous evaluation now omits enabled `ai_judge` rules from checked IDs and snapshots. Template-only reports can be assessed with agent turns, and receive the template phrase limitation. The legacy limitation remains when legacy rules are active.
- Added focused tests in `tests/test_template_rules.py`.

## Tests and TDD evidence

RED command:

```text
.venv/bin/python -m pytest tests/test_template_rules.py -q
```

Initial output:

```text
ERROR collecting tests/test_template_rules.py
ModuleNotFoundError: No module named 'core.template_rules'
!!!!!!!!!!!!!!!!!!!! Interrupted: 1 error during collection !!!!!!!!!!!!!!!!!!!!
```

After implementation, the first run had one failing `if_then` test: it supplied one agent turn with the default two-turn window, so the expected behavior was insufficient evidence. Updated the fixture to explicitly configure one turn; the separate early-ending test retains the default window.

GREEN focused command and output:

```text
.venv/bin/python -m pytest tests/test_template_rules.py -q
12 passed in 0.83s
```

Reliability regression suite:

```text
.venv/bin/python -m pytest -q tests/test_reliability*.py
255 passed, 1 warning in 3.68s
```

Full backend suite (required pre-commit run):

```text
.venv/bin/python -m pytest -q
1113 passed, 1 warning in 26.91s
```

The warning is Starlette's deprecation warning about using `httpx` with `starlette.testclient`.

## Files changed

- `core/template_rules.py` (new)
- `core/reliability.py`
- `tests/test_template_rules.py` (new)

## Self-review

- Phrase evaluation uses normalized literal phrases and word boundaries; no regex input or dependency was added.
- All matched deterministic template findings use `method='template'`; speaker-role confirmation reuses `_policy_finding`.
- `ai_judge` is filtered before report snapshots and rule checks. Template module import remains lazy in `evaluate_reliability`, avoiding a cycle.
- Existing reliability tests and the full backend suite pass, covering unchanged legacy behavior.
- `git diff --check` passed before commit.

## Concerns

- The test suite emits the existing Starlette/httpx deprecation warning noted above. No functional concerns found.
