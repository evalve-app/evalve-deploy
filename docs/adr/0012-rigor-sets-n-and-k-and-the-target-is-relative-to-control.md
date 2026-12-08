# Rigor sets n and k, and the Target is relative to the Control Experiment

Status: accepted. Decided 2026-12-07 in a grilling session. Story [sc-696](https://app.shortcut.com/team-4-1/story/696). The epic [08 Draft PR, Loop Optimization, UI](https://app.shortcut.com/team-4-1/epic/675), section "Success criteria", builds it.

This ADR changes points 2, 4 and 7 of [ADR 0010](0010-a-loop-passes-on-the-mean-pass-k-of-the-cohort.md), and its consequence "A Loop with no target uses 1.0". ADR 0010 has a dated note at those places.

Today New Loop asks the Teammate for n, k and an absolute Target, and the Target is 1.0 when the Teammate gives none. With a Target of 1.0, k has no effect: a session has a pass^k of 1 only when it passes in each Run, whatever k is. A Teammate who does not know the pass^k rule cannot choose good values. We decided that the Teammate picks a Rigor, which sets n and k, and that the Target is relative to the Control Experiment: the Target asks an Experiment to remove a share of the Control Experiment's shortfall from 1.0. We chose this because one choice with three values is easy to explain, and a relative Target is reachable for each Control Experiment below 1.0 and never asks for less than the Control Experiment has.

The terms Loop, Experiment, Control Experiment, Run, Mean pass^k, Target, Rigor, Improvement over Control, Teammate, Evalve backend, Evalve MCP and Evalve dashboard are in `GLOSSARY.md`.

## Decision

### Rigor

1. **The values of Rigor.** n_auto is the default n by the size of the cohort from ADR 0010 point 2: 10 for fewer than 10 sessions, 5 for 10 to 50 sessions, 3 for more than 50.

   | Rigor | n | k |
   |---|---|---|
   | Low | ceil(n_auto / 2) | 1 |
   | Medium (default) | n_auto | 3 |
   | High | 2 × n_auto | 5 |

2. **An explicit n or k.** An explicit n or k in the start call overrides the value that the Rigor gives. The check k ≤ n still applies to the values that result.
3. **What is stored.** `rigor` is stored in the settings of each new Loop, with the n and the k that it gives. n and k are fixed for the Loop, as in ADR 0010 point 2.

### The Target

4. **The rule.** Target = Control + g × (1 − Control).
   * Control is the mean pass^k of the first n Runs of the Control Experiment.
   * g is the Improvement over Control, with 0 < g ≤ 1. The default is 0.5.
5. **Rounding.** Control is rounded to hundredths, half up, before the rule is applied. The result is rounded in the same way.
6. **An absolute Target.** An absolute `target` in the start call overrides the rule. A start call that gives both `target` and `improvement_over_control` is refused.
7. **Fixed at the start, derived each time.** The rule is fixed when the Loop starts, and no call changes it later. The number follows from the rule and from the Control Experiment. The backend derives it each time it needs it, and does not store it. Before the Control Experiment is collected, the Target has no number.
8. **Stored Loops.** A Loop that was stored with `target: "1.0"` keeps that absolute Target.
9. **Examples.** With g = 0.5:

   | Control | Target |
   |---|---|
   | 0.00 | 0.50 |
   | 0.10 | 0.55 |
   | 0.60 | 0.80 |
   | 0.95 | 0.98 |
   | 1.00 | `already_passing` |

   The Control Experiment reaches its own Target only at 1.0, so a Loop with a relative Target ends as `already_passing` only when the Control Experiment has a mean pass^k of 1.0 (ADR 0010 point 7).

## Considered options

* **Points over Control** (Target = Control + a fixed number of points). Rejected: with 0.10, a Control of 0.95 gives 1.0, which is too strict, and a Control of 0.1 gives 0.2, which is too low.
* **Points with a floor.** Rejected: two numbers to explain and to tune.
* **Storing the resolved Target.** Rejected: the rule and the Control Experiment give the number, and a stored copy can differ from them.
* **An absolute Target of 1.0 by default** (ADR 0010 point 4). Rejected: with 1.0, k has no effect, because a session has a pass^k of 1 only when it passes in each Run.

## Consequences

* High roughly doubles the worst case in Runs. The budget stays the guard, and the start shows the worst case as in ADR 0010 point 23.
* The Evalve dashboard keeps a copy of the Rigor table to show n and k before the start. A test pins the copy to the table here. The backend stays the authority for n and k.
* The Target of a Loop has no number until the Control Experiment is collected. The Evalve MCP and the Evalve dashboard show the rule until then.
* A Teammate who wants the old rule gives an absolute `target` of 1.0.
