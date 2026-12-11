# Evalve

Evalve deploys and operates one shared Kitaru server for a team, together with the dashboard that teammates use.

## Language

### People

**Operator**:
The person who runs the Evalve CLI against the team's AWS account and signs in to the dashboard with an Admin account.
_Avoid_: admin (for the person), owner

**Teammate**:
A person whom the Operator invites, who signs in with a non-admin account.
_Avoid_: user, member

**Admin account**:
A Kitaru account with the admin flag, such as the `default` bootstrap account. In the pilot, only the Operator uses one.
_Avoid_: superuser

### Loops

**Loop**:
An ordered collection of Experiments on one agent and one cohort version, which starts with the Control Experiment and stops when an Experiment passes or a limit is reached.

**Experiment**:
One change to the agent, tested by one or more Runs. Kitaru uses the same term for the record that it stores.
_Avoid_: Round, lap, candidate

**Control Experiment**:
Experiment 0 of a Loop, which tests the agent with no change.
_Avoid_: baseline, Round 0

**Run**:
One replay of each session in the cohort version, with a verdict or an N/A from each selected evaluator.
_Avoid_: attempt

**Incomplete (a Run)**:
The condition of a Run that cannot be scored, because an evaluation is missing after an error.
_Avoid_: failed Run, red Run

**Open Run**:
The Run of a running Loop that has no result. A Loop has at most one.
_Avoid_: Run in flight, current Run, active Run

**Verdict**:
The pass or fail that an evaluation gives.
_Avoid_: score, result (for the pass or fail)

**N/A**:
An evaluation in which no result has a verdict.
_Avoid_: empty verdict, skipped

**Applies (an evaluator to a session)**:
An evaluator applies to a session when it gave a verdict for that session in every Run of the Control Experiment. Only a verdict of an evaluator that applies counts.
_Avoid_: removed session, excluded session

**Provisional result**:
The result of one session in a Run that is not collected. It can change, and it decides nothing.
_Avoid_: partial result, streamed result

**Consistent pass**:
A session that passed in every Run of an Experiment.

**Inconsistent**:
A session that passed in some Runs of an Experiment and failed in the others.
_Avoid_: flaky, mixed

**Consistent fail**:
A session that passed in no Run of an Experiment.

**Mean pass^k**:
The number by which a Loop judges an Experiment: the mean, over the sessions of the cohort, of the pass^k of each session.
_Avoid_: pass rate, score (for this number)

**Rigor**:
Low, Medium or High. It sets the number of Runs of each Experiment, the k of pass^k and the default Improvement over Control. Low gives 50%, Medium gives 75% and High gives 90%. Medium is the default Rigor.
_Avoid_: level, success criteria, confidence, tier

**Target**:
The mean pass^k that an Experiment must reach to pass. An absolute Target takes precedence. With an Improvement over Control, the rule is fixed when the Loop starts and the Target is known when the Control Experiment is collected. A start that gives neither `target` nor `improvement_over_control` uses 75% Improvement over Control.
_Avoid_: threshold, goal

**Improvement over Control**:
The share of the Control Experiment's shortfall from a mean pass^k of 1.0 that the Target asks an Experiment to remove. In New Loop, Low gives 50%, Medium gives 75% and High gives 90%. An explicit Improvement over Control overrides the value from Rigor.
_Avoid_: delta, uplift, margin, gap

**Judge**:
An evaluator that asks an LLM for its verdict.
_Avoid_: LLM evaluator, grader

**Judge cost estimate**:
The fallback cost that a Loop counts for a Judge evaluation without usable metered usage.
_Avoid_: evaluation cost, eval spend

**Confirmation**:
The second set of Runs that an Experiment gets after it reached the target.
_Avoid_: validation, re-run

**Base**:
An Experiment with completed qualification Runs whose prompt and model the next proposal builds on. Control is eligible.
_Avoid_: parent, baseline, base SHA (the commit at which the branch of a Loop starts is the start SHA)

**Winner**:
The Experiment that passed.
_Avoid_: best Experiment (for an Experiment that passed)

**Best Experiment**:
The Experiment with the highest mean pass^k, when it is higher than the Control Experiment's, in a Loop that a limit ended.
_Avoid_: winner (for an Experiment that did not pass)

**Draft PR**:
The draft pull request in the agent repo that holds the system prompt of the Winner. A Loop gets one only when the Teammate asked for it before the start and the Loop passed.
_Avoid_: Loop PR, prompt PR

**Preflight**:
The free check that the Evalve backend makes before a Loop starts, with no Replay.
_Avoid_: dry run, validation (for this check)

**End state**:
The condition of a Loop that stopped and cannot continue.
_Avoid_: end (alone), terminal state

**Outcome**:
The reason for which a Loop reached its end state.
_Avoid_: result, end reason

**Next action**:
The step that a Loop needs next while it is not at an end state.
_Avoid_: state, phase

**Drive (a Loop)**:
To start a Run of a Loop. Only the coding agent of the Loop owner drives a Loop.
_Avoid_: advance, move forward (for the start of a Run)

**Refresh (a Loop)**:
To record the result of a finished Run, or an end state that needs no new Run. A refresh starts no Run.
_Avoid_: advance, poll

**Loop owner**:
The Kitaru account that started a Loop.
_Avoid_: owner (alone), creator

**Skill Loop**:
A Loop that a loop skill ran on a Teammate's machine against Kitaru, with no state on the Evalve backend. The Evalve dashboard shows it read-only.
_Avoid_: legacy Loop, old Loop, local Loop

**Evalve backend**:
The Evalve service that owns the Loop rules and keeps the state of each Loop.
_Avoid_: Loop API, Loop state API, server

**Evalve MCP**:
The local tool server through which a coding agent runs Loops on the Evalve backend.
_Avoid_: Loop MCP, MCP server (alone), Kitaru MCP

**Coding agent**:
The AI assistant on a Teammate's machine that calls the Evalve MCP. "Agent" alone is the agent that a Loop tests.
_Avoid_: agent (alone), client

**Handoff prompt**:
Text that the Evalve dashboard writes for a Teammate to paste into a coding agent. The coding agent uses it to start the Loop.
_Avoid_: "prompt" alone for this meaning. "Prompt" alone is the system prompt of the agent, which a Loop changes.

**Approved setup**:
The New Loop values that a Teammate locks with Approve. The Handoff prompt carries those values. The coding agent starts the Loop only if it can use them exactly.
_Avoid_: config, parameters, plan

**Blocker**:
The reason a coding agent cannot start the Loop with the Approved setup. The coding agent reports the Blocker and stops.
_Avoid_: refusal (a Preflight refusal can cause a Blocker), error

**Agent image**:
The container image that holds one agent at one commit, with what it needs to run its Runs on AWS: the Kitaru worker and the Supervisor.

**Worker base image**:
The Kitaru worker image of one Kitaru version, from which each Agent image starts.
_Avoid_: worker image, Kitaru base

**Approved digest**:
The digest of a Worker base image that Evalve accepts for one Kitaru version.
_Avoid_: trusted digest, pinned digest, expected digest

**Supervisor**:
The Evalve program in a Loop task that gets the Assignments and runs one Kitaru worker for each Replay.
_Avoid_: entrypoint, runner

**Loop task**:
The task on AWS that runs the Runs of one Loop. A Loop task serves one Loop only.
_Avoid_: worker task, Fargate worker, the Fargate task of a Loop

**Task size**:
The CPU, the memory and the Replay cap of the Loop tasks of one Loop. It is chosen once, when the Loop starts, and every Loop task of that Loop uses it.
_Avoid_: profile, sizing profile, tier

**Default task size**:
The Task size that a Loop gets when no validated Task size applies to its cohort version.
_Avoid_: deployment profile

**Replay cap**:
The most Replays that one Loop task runs at the same time. The other Replays of the Run wait until a Replay ends.
_Avoid_: worker slots, Replay workers, Replay concurrency, worker limit

**Replay**:
One execution of the agent on one session of the cohort version, as a part of a Run. Kitaru uses the same term.
_Avoid_: case

**Assignment**:
What the Evalve backend gives a Loop task so that it can run one Replay.
_Avoid_: job (for what the Evalve backend gives)

**Idle (a Loop task)**:
The condition of a Loop task in which no Replay runs and no Replay waits to start. Only a Loop task is idle.
_Avoid_: idle (for a Loop)

**Failed start (a Loop task)**:
A Loop task that stopped, or gave no sign of life, before it was ready to run a Replay.
_Avoid_: launch failure, boot failure

**Wait limit**:
The longest time for which a Loop waits for a change before it stops. It starts when the backend collects the last Run of an Experiment, also of the Control Experiment.
_Avoid_: idle limit

### Secrets

**Application secret**:
The secret `evalve/application`, which holds the keys that the Kitaru server needs to start: the signing key, the encryption key and the password of the Admin account.
_Avoid_: Kitaru secret (that is a secret stored on the Kitaru server), app secret

**Database secret**:
The secret that holds the name and the password of the master user of the database.
_Avoid_: RDS secret, master secret

**Backend secret**:
The secret `evalve/backend`, which holds the keys that only the Evalve backend needs.
_Avoid_: the secret of the backend (for one key in it), worker secret

**Instance role**:
The AWS identity of the server on which Kitaru, the Evalve dashboard and the Evalve backend run. It is the only identity with which a running part of the Deployment reads the secrets. The Operator reads and makes secrets with a separate AWS login.
_Avoid_: server role, EC2 role

### Dashboards

**Bundled dashboard**:
The web UI that ships inside the Kitaru server image.
_Avoid_: Kitaru dashboard, default UI

**Evalve dashboard**:
The web UI from the separate `evalve-ui` repo that teammates use to sign in, manage API keys, and view agents and sessions.
_Avoid_: external UI, custom UI
