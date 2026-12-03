# A Loop passes on the mean pass^k of the cohort, and each Experiment builds on the best one

Decided 2026-12-02. Story [sc-608](https://app.shortcut.com/team-4-1/story/608). Not implemented yet: the epic [07 Loop rules](https://app.shortcut.com/team-4-1/epic/604) builds it. Source: the grill session on the doc "Evalve Loop: Improvement Proposal" (https://claude.ai/artifact/82LZZtjK5wgjszzTSdES3x), table "Where we landed".

Changed 2026-12-02 in a second grill session, on the open questions of the epic "07 Loop rules": points 4, 17, 19, 21, 22, 23, 24 and 25, the considered options and the consequences. Point 21 is decided after the check [sc-607](https://app.shortcut.com/team-4-1/story/607). Point 22 has no list from the provider after the check [sc-606](https://app.shortcut.com/team-4-1/story/606).

This ADR replaces points 6, 9 and 10 of [ADR 0006](0006-an-experiment-of-a-loop-is-a-commit-and-an-agent-version.md) for stage 1 (an Experiment is an override). ADR 0006 has a dated note at those points. Stage 2 of ADR 0006 does not change here (see the consequences). What stays of points 9 and 10 of ADR 0006 is in points 24 and 25 here.

Today an Experiment passes when it has N green Runs in a row, and one red Run ends it. Each Experiment starts again from the agent with no change. The rule came from the `evalve-loop` script. The `kitaru-loop` skill had a fuller rule. The session named three limits of today's rule: one red Run ends an Experiment, an N/A from an evaluator makes a Run incomplete, and a Loop cannot put two fixes together. We decided that an Experiment passes on the mean pass^k over the sessions of the cohort, that the Control Experiment decides where each evaluator applies, and that each new Experiment builds on the best Experiment so far. We chose this because the old rule is a special case of pass^k (n = k = N, and a target of 1.0), so there is one rule to explain and to test.

The terms Loop, Experiment, Control Experiment, Run, Replay, Verdict, N/A, Applies, Incomplete, Consistent pass, Inconsistent, Consistent fail, Mean pass^k, Target, Confirmation, Base, Winner, Best Experiment and Preflight are in `GLOSSARY.md`.

## Decision

### When an Experiment passes

1. **The number.** A session passes in a Run when each evaluator that applies to it gives a pass. With c passes in n Runs, the pass^k of a session is C(c, k) / C(n, k), as tau-bench defines it. The mean pass^k of an Experiment is the mean over the sessions of the cohort. A session to which no evaluator applies is not in the mean. The Loop compares this one number to the target, and ranks Experiments by it.
2. **n and k.** Each Experiment gets n Runs. The default n comes from the size of the cohort: 10 for fewer than 10 sessions, 5 for 10 to 50 sessions, 3 for more than 50. The default k is 3. The Teammate can change the two values when the Loop starts. They are fixed after that. When the Teammate gives no n, the backend sets it at the preflight and records it in the settings of the Loop.
3. **Each Experiment gets all n Runs.** A red Run does not end an Experiment, and no Experiment ends early because the target is out of reach. An Experiment has fewer than n Runs only by point 24, or when the budget ends the Loop.
4. **The target.** The target is a value for the mean pass^k. It is optional when the Loop starts. With no target, the Loop waits after the Control Experiment until the Teammate sets one, and the wait limit applies. The wait for the target and the wait for the first change have one wait limit together: it starts when the backend collects the last Run of the Control Experiment, and it does not start again when the target is set. A dashboard session and a Bearer credential can set the target, each only for the Loop owner. The call starts no Run, so it does not drive the Loop (ADR 0004 point 6). A target that is set after the Control Experiment must be higher than the mean of the Control Experiment. The target is fixed when it is set.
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
17. **A prompt and a model.** An Experiment is a prompt and a model, and one of the two is different from the base. A model change runs with the prompt of the base. There is no order between the two kinds of change. The coding agent sends one change, a prompt or a model. The backend builds the override of the Experiment from the base and that change, so one override can hold a prompt and a model together. A Loop changes nothing else: no model parameters and no code.
18. **Which kinds a Loop allows.** The Teammate says before the start whether the prompt, the model or both can change (`allowed_changes`). It is fixed for the Loop.
19. **One change, one Experiment at a time.** The backend refuses a change that an earlier Experiment of the Loop used. It ignores spaces at the two ends of a prompt when it compares. The check compares the prompt and the model as a pair: a prompt that an earlier Experiment used with a different model is a new change. The backend also refuses a pair that is equal to the Control Experiment.
20. **What the backend gives the coding agent when the Loop needs a change.** The base, with its prompt and its mean. The group of each session. For the first 6 sessions in cohort order that are not a consistent pass: one failed Replay of the base, with "failed x of n Runs" and the input of the session. The first 3 passing Replays in cohort order, with the input. Each long text field is cut at 1,200 characters. The prompt or model of each earlier Experiment, as today. The text of the MCP tool gives the rules for a prompt (no session ID, no expected answer, no evaluator wording) and three instructions for the choice of a change. The backend checks none of these.
21. **The prompt and the model of the Control Experiment.** The backend reads them from the Replays of the Control Experiment: what the agent sent to the model. It ignores each model call that has no system prompt, such as an embedding call. If the other calls all have the same prompt and the same model, these are the prompt and the model of the Control Experiment. The model is the name that the agent asked for, not the name in the answer of the provider. The `OPENAI_MODEL` setting is not the source. If the calls show more than one prompt or more than one model, the coding agent must state the two values in the start call (`control_prompt`, `control_model`), and they must be equal to a prompt and a model that the Replays show. For each other agent the statement is optional. The Loop ends with the outcome `error` after the Control Experiment when the Replays show more than one prompt or model and there is no statement, and when a statement is different from what the Replays show. The reason gives the values that the Replays show. The comparison ignores spaces at the two ends of a prompt. The backend makes this check only for the Control Experiment, which is the only Experiment with no override.
22. **The list of models.** A Loop that allows a model change must get its list of models in the start call. The list is fixed. The Loop does not ask the provider for a list (see the considered options).

### When a Loop stops

23. **Limits.** A limit on the number of Experiments replaces `max_runs`. The Teammate must give it: the backend has no default. The Control Experiment does not count. The budget stays as the limit in dollars. At the start, the backend shows the worst case in Runs and in dollars. The worst case counts complete Runs only.
24. **Incomplete Runs.** Two incomplete Runs in a row end the Loop only in the Control Experiment. In a later Experiment they end that Experiment, which counts for the limit, and the Loop asks for the next change. Two Experiments in a row that end in this way end the Loop with the outcome `error`. An incomplete Run costs its estimate against the budget, and $0 when no worker claimed an agent task of it, as in ADR 0006 point 9. It counts for no limit other than the two in a row. A failed start is not an incomplete Run and does not end an Experiment. In each Experiment, the Loop still ends with the outcome `error` and with no new Run after three failed starts of its Loop task in a row, after a 4xx refusal from AWS that is not throttling, and after a failed start that cannot succeed in a new attempt (ADR 0006 points 9 and 13).
25. **Outcomes.** `passed`, `already_passing`, `budget_reached`, `max_experiments` (the new name of `max_runs`), `stopped_idle`, `error` and `stopped_by_user`. `stopped_idle` is also the outcome when the wait for a target reaches the wait limit. The status `completed` means that the Loop finished and has a result: `passed`, `already_passing`, `budget_reached` and `max_experiments` have it. A Loop that did not finish has a different status: `cancelled` for `stopped_by_user` and for `stopped_idle`, and `failed` for `error`. In ADR 0006 point 10, `stopped_idle` had the status `completed`.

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
* **A second try for a change that did not pass.** Rejected: n Runs already answer one unlucky Run, and each new try makes a lucky pass more likely.
* **The evaluations of the original sessions decide where an evaluator applies.** Rejected: the Control Experiment runs first in each Loop, so it gives the answer also for a cohort that nobody evaluated.
* **A role "report" for an evaluator, a threshold on a number, and a mark for a validated judge** (the `kitaru-loop` skill). Not now: each selected evaluator decides, and the Loop holds no threshold.
* **Each Experiment starts from the agent with no change** (ADR 0006 point 6). Rejected: the target is a mean, so a cohort with two causes of failure needs two fixes together.
* **Several candidate changes for each Experiment.** Rejected: it changes what an Experiment is.
* **The scores of each earlier Experiment for the coding agent.** Not now: it gets the base and the list of what was tried.
* **Code changes.** Not now, on the roadmap: they need the Git flow, a new agent image for each Experiment and a new security decision.
* **A check that refuses a change which breaks the rules for a prompt.** Rejected: the backend could check only session IDs by exact match, and a model in the backend that reads prompts is parked (sc-258).
* **Sessions that the coding agent does not see** (held-back sessions). Not now, on the roadmap.
* **A plateau stop, and notes for a session that is stuck or for changes that go back and forth.** Not now, on the roadmap: the limit on Experiments and the budget end a Loop that makes no progress.
* **Stop the Replays of a session when its pass^k cannot change.** Not now, on the roadmap: it would take away the group of the session.
* **A cost limit that decides whether an Experiment passes.** Rejected: the budget is the one guard for cost.
* **The Loop task asks the provider for the list of models, and the Teammate picks after the Control Experiment.** Not now, on the roadmap. The check sc-606 found that the Supervisor never holds the model key of the agent: only the agent process gets it. The Supervisor could only read the key from the environment of an agent process, and the Loop would need a new field in the poll of the Loop task, a new contract version of the Supervisor, a second wait for a person, and the first call from Evalve to a model provider. The coding agent gives the list in the start call and confirms the names with the Teammate.
* **The first model call gives the prompt and the model of the Control Experiment** (the Evalve dashboard does this). Rejected: it can be the wrong prompt, and then each change builds on a false start.
* **A Loop refuses an agent with more than one prompt or model.** Rejected: an agent with a router or with sub-agents could not run a Loop.
* **Each model call counts for point 21, also a call with no system prompt.** Rejected: each agent that does retrieval would need the statement, with the same text for each Loop.
* **The status `completed` for `stopped_idle`** (ADR 0006 point 10). Rejected: a reader could not tell from the status if a Loop has a result.
* **A best Experiment after an error, a cancel or the wait limit.** Rejected: a Loop that did not finish must not point at an Experiment.
* **One mean over all 2n Runs for the winner.** Rejected: the first Runs chose the winner, so one number would mix them with the Runs that tested it.

## Consequences

* A Loop costs n Runs before its first change, and n Runs for each Experiment, with n more for each Experiment that reaches the target. Today a red Control Experiment costs one Run. An Experiment that cannot reach the target costs all of its n Runs.
* A mean can hide a session that fails each Run. Example: 20 sessions, n = 5, k = 3, a target of 0.9, and two sessions that fail each Run. The Experiment passes.
* `passed` means "better on this cohort". It does not mean "a better agent". Nothing in the Loop says so, because the Loop shows numbers only.
* The Experiment that passes is a stack of changes. "Which change did it" becomes "which changes, in which order".
* When a different model is the base, each later Experiment runs on it. The Loop does not show whether that model alone would pass, and it does not try to go back to a cheaper model.
* A Loop with no target at the start cannot continue after the Control Experiment with no person. The time that the Teammate uses to set the target is taken from the time for the first change, because the two waits have one wait limit.
* A change that is truly a little above the target can miss by chance. It cannot be tried again in the same Loop.
* The more Runs the Control Experiment gets, the more results stop counting, because one N/A in one of its Runs is sufficient (point 10).
* The backend does not check the list of models against the provider. A model name that the agent cannot run fails in its Experiment, which counts for the limit on Experiments.
* An agent with more than one prompt or model, and no statement of the two values, uses the n Runs of the Control Experiment before the Loop ends, because the preflight cannot see its model calls. A chat call with no system prompt is not read, so the model of the Control Experiment can be incomplete for an agent that makes such a call with a second model.
* The store, the API, the Evalve MCP and the Evalve dashboard change: the settings n, k, the target and the limit on Experiments; a next action and a call for the target; the outcome `max_experiments`; the status `cancelled` for `stopped_idle`; the values `control_prompt` and `control_model` of the start call, which become optional and checked; one new call from the backend to Kitaru, for the model calls of a Replay; no `required_consecutive_greens`, `max_runs` or `green_streak`. The dashboard stops its own calculation of "Best experiment" and "Got worse".
* The work ships as one release. Each story merges to `main` when it is done, and no version of the backend, the Evalve MCP or the Evalve dashboard is released before each story is done. The API stays `/v1`. No stored Loop is carried over: the deployment is built new after the release, and a snapshot from before the release is not restored into it.
* "Base" alone is now the Experiment of point 16. The commit at which the branch `loop/<id>` starts ("the base SHA" in ADR 0006 points 6 and 8) gets the name "start SHA" in the Git flow epic.
* Stage 2 of ADR 0006 needs a new decision in the Git flow epic. Point 3 there removes the `model` override, but an Experiment is now a prompt and a model. Point 6 there applies each change to the base SHA and reverts a failed Experiment, but an Experiment now builds on the base. The best Experiment gets no draft PR.
* Revisit when a Teammate cannot give the list of models (point 22), when an agent records its model calls in a different way (point 21), when held-back sessions come, when a Loop must change code, or when the team wants to let a session decide again.
