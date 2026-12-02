# A Loop passes on the mean pass^k of the cohort, and each Experiment builds on the best one

**Draft.** Proposed 2026-12-02. Not accepted yet. Story: [sc-608](https://app.shortcut.com/team-4-1/story/608). Source: the grill session on the doc "Evalve Loop: Improvement Proposal" (https://claude.ai/artifact/82LZZtjK5wgjszzTSdES3x), table "Where we landed".

Points 21 and 22 are not decided. Each depends on a check that is not done.

When the team accepts this ADR, it replaces points 6, 9 and 10 of [ADR 0006](0006-an-experiment-of-a-loop-is-a-commit-and-an-agent-version.md) for stage 1 (an Experiment is an override). ADR 0006 gets a dated note at those points. Stage 2 of ADR 0006 does not change here (see the consequences).

Today an Experiment passes when it has N green Runs in a row, and one red Run ends it. Each Experiment starts again from the agent with no change. The rule came from the `evalve-loop` script. The `kitaru-loop` skill had a fuller rule. The session named three limits of today's rule: one red Run ends an Experiment, an N/A from an evaluator makes a Run incomplete, and a Loop cannot put two fixes together. We decided that an Experiment passes on the mean pass^k over the sessions of the cohort, that the Control Experiment decides where each evaluator applies, and that each new Experiment builds on the best Experiment so far. We chose this because the old rule is a special case of pass^k (n = k = N, and a target of 1.0), so there is one rule to explain and to test.

The terms Loop, Experiment, Control Experiment, Run, Replay, Verdict, N/A, Applies, Incomplete, Consistent pass, Inconsistent, Consistent fail, Mean pass^k, Target, Confirmation, Base, Winner, Best Experiment and Preflight are in `GLOSSARY.md`.

## Decision

### When an Experiment passes

1. **The number.** A session passes in a Run when each evaluator that applies to it gives a pass. With c passes in n Runs, the pass^k of a session is C(c, k) / C(n, k), as tau-bench defines it. The mean pass^k of an Experiment is the mean over the sessions of the cohort. A session to which no evaluator applies is not in the mean. The Loop compares this one number to the target, and ranks Experiments by it.
2. **n and k.** Each Experiment gets n Runs. The default n comes from the size of the cohort: 10 for fewer than 10 sessions, 5 for 10 to 50 sessions, 3 for more than 50. The default k is 3. The Teammate can change the two values when the Loop starts. They are fixed after that. When the Teammate gives no n, the backend sets it at the preflight and records it in the settings of the Loop.
3. **Each Experiment gets all n Runs.** A red Run does not end an Experiment, and no Experiment ends early because the target is out of reach. An Experiment has fewer than n Runs only by point 24, or when the budget ends the Loop.
4. **The target.** The target is a value for the mean pass^k. It is optional when the Loop starts. With no target, the Loop waits after the Control Experiment until the Teammate sets one, and the wait limit applies. A target that is set after the Control Experiment must be higher than the mean of the Control Experiment. The target is fixed when it is set.
5. **Passing and confirmation.** An Experiment that reaches the target on its n Runs gets n new Runs. It passes when it reaches the target again on the new Runs alone. Then the Loop ends as `passed`. If the new Runs do not reach the target, the Experiment does not pass and the Loop asks for the next change.
6. **No session decides alone.** Only the mean decides. An Experiment can pass when a session did worse than in the Control Experiment. There is no floor for a session and no regression check.
7. **`already_passing`.** If the target was given at the start and the mean of the Control Experiment reaches it, the Loop ends as `already_passing`, with no confirmation. If the mean of the Control Experiment is 1.00, the Loop ends as `already_passing` and does not wait for a target.
8. **A Run has no colour.** A Run shows "x of y sessions passed", or that it is incomplete. The settings `required_consecutive_greens` and `max_runs` and the value `green_streak` are removed.

### Evaluators and N/A

9. **Who sets the verdict.** The evaluator sets the verdict. The Loop holds no threshold of its own and reads no labels. An evaluation with no verdict is an N/A.
10. **Where an evaluator applies.** The Runs of the Control Experiment decide. If one of them gives an N/A for a session, the result of that evaluator for that session does not count for the rest of the Loop. No session is removed: each Run replays each session, each evaluator runs on it, and the Loop shows each result. A result that does not count is shown in grey.
11. **An N/A after the Control Experiment.** Where an evaluator applies, a later N/A is a fail.
12. **Several results from one evaluator for one session.** Each result with a verdict must be a pass. An N/A among the results is ignored. The evaluation is an N/A only when no result has a verdict.
13. **An evaluator that counts for no session** is removed from the settings of the Loop after the Control Experiment. The result of the Control Experiment records its name and the reason. If no evaluator counts for a session of the cohort, the Loop ends with the outcome `error` and the reason in words.
14. **A missing result is not an N/A.** A result that is missing because of an error makes the Run incomplete. The Run gets a retry. The reason names the session and the evaluator.
15. **The original sessions.** The Loop does not read the evaluations of the original sessions. A cohort with no evaluation on its original sessions is accepted.

### What an Experiment changes

16. **The base.** Each new Experiment is one change on the base. The base is the best Experiment so far by point 27, or the Control Experiment when there is none. The backend names the base. This replaces "changes do not accumulate".
17. **A prompt and a model.** An Experiment is a prompt and a model, and one of the two is different from the base. A model change runs with the prompt of the base. There is no order between the two kinds of change. A Loop changes nothing else: no model parameters and no code.
18. **Which kinds a Loop allows.** The Teammate says before the start whether the prompt, the model or both can change (`allowed_changes`). It is fixed for the Loop.
19. **One change, one Experiment at a time.** The backend refuses a change that an earlier Experiment of the Loop used. It ignores spaces at the two ends of a prompt when it compares. To confirm: the check compares the prompt and the model together.
20. **What the backend gives the coding agent when the Loop needs a change.** The base, with its prompt and its mean. The group of each session. For the first 6 sessions in cohort order that are not a consistent pass: one failed Replay of the base, with "failed x of n Runs" and the input of the session. The first 3 passing Replays in cohort order, with the input. Each long text field is cut at 1,200 characters. The prompt or model of each earlier Experiment, as today. The text of the MCP tool gives the rules for a prompt (no session ID, no expected answer, no evaluator wording) and three instructions for the choice of a change. The backend checks none of these.
21. **The prompt and the model of the Control Experiment (not decided, depends on a check).** The backend reads them from the Replays of the Control Experiment: what the agent sent to the model. The coding agent does not state them (`control_prompt`, `control_model`), and the `OPENAI_MODEL` setting is not the source. The check: the rule for an agent that calls the model with more than one prompt or model, on the pilot agent.
22. **The list of models (not decided, depends on a check).** When a Loop allows a model change and has no list from the start, the Loop task asks the provider, during the Control Experiment, which models the model key of the agent can use. The Loop then waits after the Control Experiment, and the Teammate picks the models. The picks are fixed. The check: that the Supervisor can read the model key.

### When a Loop stops

23. **Limits.** A limit on the number of Experiments replaces `max_runs`. The Teammate must give it: the backend has no default. The Control Experiment does not count. The budget stays as the limit in dollars. At the start, the backend shows the worst case in Runs and in dollars.
24. **Incomplete Runs.** Two incomplete Runs in a row end the Loop only in the Control Experiment. In a later Experiment they end that Experiment, which counts for the limit, and the Loop asks for the next change. Two Experiments in a row that end in this way end the Loop with the outcome `error`.
25. **Outcomes.** `passed`, `already_passing`, `budget_reached`, `max_experiments` (the new name of `max_runs`), `stopped_idle`, `error` and `stopped_by_user`. `stopped_idle` is also the outcome when the wait for a target or for the pick of models reaches the wait limit.

### What a Loop reports

26. **Who works out the numbers.** The backend works out the mean of each Experiment, the group of each session, the best Experiment, the sessions that did worse than in the Control Experiment, and the cost of each session. The Evalve dashboard and the coding agent read the same numbers, while the Loop runs and after it ends.
27. **The best Experiment.** Only an Experiment with all n Runs can be the best. Its number is the mean over all of its Runs, so over 2n Runs if it had confirmation. It is named only if that mean is higher than the mean of the Control Experiment. On a tie, the earlier Experiment wins.
28. **What a Loop says at its end.**
    * `passed`: the winner, with two means side by side, one for its first n Runs and one for its n confirmation Runs.
    * `budget_reached` and `max_experiments`: that a limit ended the Loop, and the best Experiment. The Loop does not call it a winner.
    * `error`, `stopped_by_user` and `stopped_idle`: that the Loop did not finish. No best Experiment.
29. **Numbers only.** The Loop makes no statement about the strength of a result. The cost is shown for each session of each Experiment, next to the cost in the Control Experiment, and it decides nothing.

## Considered options

* **Keep N green Runs in a row.** Rejected: one unlucky Run ends a good change, and the rule is a special case of pass^k.
* **A floor for each session** (the `kitaru-loop` skill: "allow one miss"). Rejected: a floor overrules a target that the Teammate sets below 1.0, and it refuses good changes more often when the cohort is larger.
* **A regression check: an Experiment does not pass when a session goes from consistent pass to consistent fail.** The team leaned to it first and took it back: one session must not make an Experiment fail. The sessions that did worse are listed.
* **End an Experiment early when the target is out of reach.** The team leaned to it first and took it back: an Experiment that ended early could not become the base or the best Experiment, so the gain of a change that helped, but not enough, was lost.
* **End an Experiment early only when it cannot do better than the base.** Rejected. The team gave no reason.
* **A second try for a change that did not pass.** Rejected: n Runs already answer one unlucky Run, and each new try makes a lucky pass more likely.
* **The evaluations of the original sessions decide where an evaluator applies.** Rejected: the Control Experiment runs first in each Loop, so it gives the answer also for a cohort that nobody evaluated.
* **A role "report" for an evaluator, a threshold on a number, and a mark for a validated judge** (the `kitaru-loop` skill). Not now: each selected evaluator decides, and the Loop holds no threshold.
* **Each Experiment starts from the agent with no change** (ADR 0006 point 6). Rejected: the target is a mean, so a cohort with two causes of failure needs two fixes together.
* **Several candidate changes for each Experiment.** Rejected. The team gave no reason. Noted in the session: it changes what an Experiment is.
* **The scores of each earlier Experiment for the coding agent.** Not now: it gets the base and the list of what was tried.
* **Model parameters as a third kind of change.** Rejected. The team gave no reason.
* **Code changes.** Not now, on the roadmap: they need the Git flow, a new agent image for each Experiment and a new security decision.
* **A check that refuses a change which breaks the rules for a prompt.** Rejected: the backend could check only session IDs by exact match, and a model in the backend that reads prompts is parked (sc-258).
* **Sessions that the coding agent does not see** (held-back sessions). Not now, on the roadmap.
* **A plateau stop, and notes for a session that is stuck or for changes that go back and forth.** Not now, on the roadmap: the limit on Experiments and the budget end a Loop that makes no progress.
* **Stop the Replays of a session when its pass^k cannot change.** Not now, on the roadmap: it would take away the group of the session.
* **A cost limit that decides whether an Experiment passes.** Rejected: the budget is the one guard for cost.
* **The Teammate types the list of models.** Rejected: it is too difficult for a Teammate. A list from the start still works.
* **Statements about the strength of a result in the report** (the `kitaru-loop` skill: the rule of three, what the evaluators do not measure). Rejected. The team gave no reason.
* **A best Experiment after an error, a cancel or the wait limit.** Rejected: a Loop that did not finish must not point at an Experiment.
* **One mean over all 2n Runs for the winner.** Rejected. The team gave no reason. Noted in the session: the first Runs chose the winner, so one number would mix them with the Runs that tested it.

## Consequences

* A Loop costs n Runs before its first change, and n Runs for each Experiment, with n more for each Experiment that reaches the target. Today a red Control Experiment costs one Run. An Experiment that cannot reach the target costs all of its n Runs.
* A mean can hide a session that fails each Run. Example: 20 sessions, n = 5, k = 3, a target of 0.9, and two sessions that fail each Run. The Experiment passes.
* `passed` means "better on this cohort". It does not mean "a better agent". Nothing in the Loop says so, because the Loop shows numbers only.
* The Experiment that passes is a stack of changes. "Which change did it" becomes "which changes, in which order".
* When a different model is the base, each later Experiment runs on it. The Loop does not show whether that model alone would pass, and it does not try to go back to a cheaper model.
* A Loop with no target at the start, or with a model change and no list of models, cannot continue after the Control Experiment with no person.
* A change that is truly a little above the target can miss by chance. It cannot be tried again in the same Loop.
* The more Runs the Control Experiment gets, the more results stop counting, because one N/A in one of its Runs is sufficient (point 10).
* With point 22, Evalve gets its first code that calls a model provider. The list of the provider holds models that the agent cannot run, so a bad pick fails in its Experiment.
* The store, the API, the Evalve MCP and the Evalve dashboard change: the settings n, k, the target and the limit on Experiments; a next action and a call for the target, and one of each for the pick of models; the outcome `max_experiments`; no `required_consecutive_greens`, `max_runs` or `green_streak`. The dashboard stops its own calculation of "Best experiment" and "Got worse".
* Stage 2 of ADR 0006 needs a new decision in the Git flow epic. Point 3 there removes the `model` override, but an Experiment is now a prompt and a model. Point 6 there applies each change to the base SHA and reverts a failed Experiment, but an Experiment now builds on the base. The best Experiment gets no draft PR.
* Revisit when the two checks have results (points 21 and 22), when held-back sessions come, when a Loop must change code, or when the team wants to let a session decide again.
