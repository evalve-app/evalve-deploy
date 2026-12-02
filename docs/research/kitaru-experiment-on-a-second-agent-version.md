# A Kitaru experiment on a second agent version, and `baseline` lookups under it

Research date: 2026-12-01. Ticket: [sc-585](https://app.shortcut.com/team-4-1/story/585). Map: [sc-584](https://app.shortcut.com/team-4-1/story/584).

**Questions.**

1. Can a Kitaru experiment run a cohort version on an agent version that is not the agent version of the Control Experiment, with no override? Which field of the create body selects the agent version?
2. A Loop permits a `history` tool policy only with the scope `baseline`. Does a lookup of a Replay on a new agent version read the tool results of the session that it replays, as it does on the pinned agent version?

**Sources.**

- The Kitaru source at tag `python/kitaru/v0.27.6`, commit `96dfb82`, read from a local clone. Paths that start with `src/kitaru/`, `docs/book/`, `openapi/` or `tests/` are in this repository.
- The Kitaru documentation in `docs/book/` at the same commit. The published documentation site was not read.
- The package `kitaru[server]==0.27.6` from PyPI, for the run in section 4.
- `evalve-backend` at commit `22e8840`. Paths that start with `src/evalve_backend/` are in this repository.
- The pilot agent `JavaScript-chatbot` at commit `91297dd`. Paths that start with `backend/` are in this repository.
- `evalve-deploy` at commit `efb20cf` for the version of the server.
- The earlier note `docs/research/kitaru-history-tool-lookup-across-runs.md` on the local branch `research/kitaru-history-tool-lookup-across-runs` ([sc-431](https://app.shortcut.com/team-4-1/story/431)). This note checks its facts on the scope `baseline` again and adds the agent version.

**The Kitaru version of the server.** The default `server_image` is `zenmldocker/kitaru-server@sha256:05ea0048…1d47`, with the comment `# 0.27.6` (`infra/variables.tf:71`) **[V]**. ADR 0001 records that the Docker Hub tag `0.27.6` resolved to this digest on 2026-11-11 (`docs/adr/0001-evalve-dashboard-as-pinned-ui-image.md`, section "Kitaru version contract") **[V]**. The pilot agent pins `kitaru[cli]==0.27.6` (`backend/pyproject.toml:8`) **[V]**.

**Labels.** **[V]** = read in the source at the commit. **[D]** = read in the Kitaru documentation at the commit. **[R]** = run on this machine (section 4). **[I]** = the author's inference from verified facts. **[U]** = not verified.

**Limits of this note.**

- No live server was called. Nothing was created on a Kitaru server or on AWS.
- The run in section 4 uses the service code of the published package and the in-memory repositories of the Kitaru test suite. It does not run the SQL queries, the HTTP layer, a worker or an agent. The SQL of the lookup is read from source only.
- The version of the deployed server was not read from the server. If the Operator gave a different `server_image`, the facts can be different.
- Section 5 lists the limits that the decision tickets must know.

## Summary

- **Question 1: yes [V] [D] [R].** Kitaru accepts a run on each runnable agent version of the agent of the experiment. The experiment can have no override.
- **No field of the experiment create body selects the agent version [V].** The experiment holds `agent_id` only. The field is `agent_version_id` in the body of `POST /api/v1/experiments/{experiment_id}/runs`. It is required.
- **Kitaru has no Control Experiment and no relation between experiments [V].** Each run names its own agent version. Kitaru does not compare the agent version of a run with the agent version of a different run, or with the agent version that recorded the sessions.
- **"No override" must be an absent or null `override`, not `{}` [V] [R].** Kitaru stores `{}` as an override. The Evalve backend already leaves the field out when the override is empty **[V]**.
- **Question 2: yes, on the server [V] [R].** A `baseline` lookup reads the baseline session of the Replay. The query uses the ID of that session, the cache key and the occurrence. It does not use the agent version. A Replay on a new agent version gets the same answer for the same request.
- **The request comes from the agent code [V].** The agent computes the cache key from the tool name and the arguments, and it counts the occurrence. A new agent version that sends a different tool name, different arguments or a different order of calls gets a miss, and the miss follows `on_miss` **[V]** **[D]**.
- **Kitaru stores no code for an agent version [V].** A worker runs the command of the agent version in its own files. The backend starts the Loop task from the image of the pinned agent version **[V]**. How a Loop task runs a second agent version is a decision for a later ticket (section 5).

## 1. Where Kitaru holds the agent version

### The experiment

- The create request has these fields: `name`, `description`, `agent_id`, `override`, `tool_policy`, `evaluators` (`src/kitaru/api_models/v1/experiment.py:29-43`) **[V]**.
- The request model refuses each other field (`src/kitaru/api_models/v1/base.py:91-94`) **[V]**. The OpenAPI file of 0.27.6 has `additionalProperties: false` for `ExperimentCreateRequest` (`openapi/openapi.json`) **[V]**. A create body with `agent_version_id` is refused with the error type `extra_forbidden` **[R]**.
- The stored experiment has an owner, a name, a description, an agent ID and the ID of one replay config (`src/kitaru/server/application/services/experiment_service.py:222-228`) **[V]**. The replay config holds the override, the tool policy and the evaluators (`src/kitaru/server/domain/replay_config.py:132-141`) **[V]**.
- The name of an experiment is unique for one agent (`src/kitaru/server/adapters/db/orm/experiment.py:124-125`) **[V]**.
- The override, the tool policy and the evaluators cannot change after the first run (`experiment_service.py:335, 363`, `src/kitaru/server/domain/experiment.py:105-106`) **[V]**.
- The documentation says the same: "The **experiment** holds the _change_: an override (model, prompt, params), a tool policy, and the evaluator list." (`docs/book/concepts/experiments.md:12`) **[D]**.

### The run

- The route is `POST /api/v1/experiments/{experiment_id}/runs` (`src/kitaru/server/adapters/rest/routers/experiments.py:185-191`, `openapi/openapi.json`) **[V]**.
- The request has `cohort_version_id` and `agent_version_id`, and both are required. It also has `baseline_evaluation_mode` and the deprecated `evaluate_baselines` (`src/kitaru/api_models/v1/experiment_run.py:58-72`) **[V]**. A body with no `agent_version_id` is refused with the error type `missing` **[R]**.
- The stored run has `agent_version_id` (`experiment_service.py:486-493`) **[V]**.
- The documentation says: "An **experiment run** supplies the _population and the code_: one cohort version and one agent version. Run the same experiment against next week's cohort version, or the same cohort against your PR's agent version." (`docs/book/concepts/experiments.md:13`) **[D]**.

### The Replay and its task

- A Replay has no field for the agent version. It has a job ID, a run ID, a replay config ID, a baseline session ID and a result session ID (`src/kitaru/server/domain/replay.py:119-133`) **[V]**.
- The agent version is on the agent task of the Replay. The server makes one agent task for each Replay, with the agent version of the run and with a label for that agent version (`src/kitaru/server/application/services/replay_pipeline.py:265-273`, `src/kitaru/server/application/services/job_service.py:58-68`) **[V]** **[R]**.
- The result session of a Replay gets the agent version of its task. A session create request that names a different agent version is refused (`src/kitaru/server/application/services/session_service.py:246-256`) **[V]**.

## 2. Question 1: a run on a second agent version, with no override

### What the server checks when a run starts

All checks are in `start_run` (`experiment_service.py:462-509`) **[V]**.

| Check | Result if it fails | Source |
| --- | --- | --- |
| The cohort version has one session or more | Refused | `experiment_service.py:468-469` **[V]** |
| The cohort version belongs to the agent of the experiment | Refused | `experiment_service.py:470-475` **[V]** |
| The agent version exists and its agent is not deleted | Refused | `src/kitaru/server/adapters/db/repositories/agent_version_repository.py:231-252` **[V]** |
| The agent version belongs to the agent of the experiment | Refused, `AgentVersionAgentMismatch` | `src/kitaru/server/application/services/agent_version_resolution.py:49-51` **[V]** **[R]** |
| The agent version has a run spec | Refused, `AgentVersionWithoutRunSpec` | `agent_version_resolution.py:52-53` **[V]** |
| The runtime capabilities of the agent version permit the override and the tool policy of the experiment | Refused | `experiment_service.py:479-482`, `src/kitaru/server/domain/replay_config.py:162-179` **[V]** **[R]** |

The server does these checks and no others on the agent version **[V]**. It does not read:

- the agent version of an earlier run of the same experiment,
- the agent version of a run of a different experiment,
- the agent version that recorded the sessions of the cohort version.

So these two shapes are both accepted **[V]** **[R]**:

- One experiment with no override, and two runs on two agent versions. The run numbers are 1 and 2.
- Two experiments with no override. The run of the first is on agent version 1, and the run of the second is on agent version 2. This is the shape of stage 2 of ADR 0006: one Kitaru experiment for each Experiment.

The documentation gives the same use: "Code changes need no override at all: register the new code as an agent version and pass its `agent_version_id`." (`docs/book/guides/replay-and-overrides.md:103`) **[D]**. The regression guide starts a run with `--agent support-agent@2` and the comment "your PR's registered version" (`docs/book/guides/regression-suite.md:116-135`) **[D]**.

### No override

- `override` is optional in the create request, and its default is null (`experiment.py:35-37`) **[V]**.
- A null or absent `override` is stored as no override (`src/kitaru/server/adapters/rest/mapping/experiments.py:110-114`, `experiment_service.py:216-221`) **[V]** **[R]**.
- An `override` of `{}` is not null. The server stores an override object in which each field is null (`mapping/experiments.py:110-114`, `src/kitaru/server/adapters/rest/mapping/replay_config.py:38-52`) **[V]** **[R]**.
- The capability check reads only if the override is null. A run on an agent version whose runtime capabilities have `overrides: false` is accepted with a null override, and refused with `{}`: "The agent version does not support replay overrides" (`replay_config.py:172-173`) **[V]** **[R]**. The default of `overrides` and of `tool_policies` is true (`src/kitaru/server/domain/agent_version.py:111-115`) **[V]**.
- The Evalve backend adds `override` to the create body only when the override is not empty (`src/evalve_backend/executor.py:142-143`) **[V]**. The Control Experiment has the override `{}` in the store (`src/evalve_backend/store.py:349`) **[V]**. So the Control Experiment of each Loop today is already a Kitaru experiment with no override **[I]**.

### Kitaru does not compare two agent versions

- No route compares two runs or two experiments. The comparison of Kitaru is in one run: the baseline sessions against the result sessions (`src/kitaru/server/adapters/rest/routers/experiment_runs.py:104-108`, `docs/book/concepts/experiments.md:85-96`) **[V]** **[D]**.
- The Evalve backend starts each Run with `baseline_evaluation_mode: none` (`executor.py:192-197`) **[V]**. So Kitaru gives results for the result sessions only, and Evalve does the comparison of the Control Experiment with an Experiment **[I]**.

## 3. Question 2: a `baseline` lookup of a Replay on a new agent version

### The server side

- The server reads the tool policy from the replay config of the Replay, not from the request (`src/kitaru/server/application/services/replay_service.py:332-347`) **[V]**.
- For the scope `baseline`, the server searches one session: `replay.baseline_session_id`. With an occurrence it uses `find_nth_by_cache_key_in_session`. Without an occurrence it uses `find_latest_by_cache_key_in_session` (`replay_service.py:408-415`) **[V]**.
- The two queries filter on the session ID, the cache key and the status of the node. They have no join and no filter on an agent version (`src/kitaru/server/adapters/db/repositories/session_node_repository.py:280-298, 300-332`) **[V]**.
- The baseline session of a Replay is a member session of the cohort version of the run. The agent version of the run does not select it (`experiment_service.py:483, 497-498`, `replay_pipeline.py:242-252`) **[V]**.
- The access check for a task token compares the job of the token with the job of the Replay. It does not read an agent version (`replay_service.py:371-387`) **[V]**.
- The server computes the cache key of a recorded tool call when it stores the node (`src/kitaru/server/application/services/session_node_service.py:143`) **[V]**. The key is a SHA-256 digest of the tool name and the canonical JSON of the inputs. It contains no agent version (`src/kitaru/cache_keys.py:21-45`) **[V]**.

So, for the same `tool_name`, `cache_key` and `occurrence`, a Replay on a new agent version and a Replay on the pinned agent version get the same node of the same session **[V]** **[R]**. In the run of section 4, three Replays of one baseline session (agent version 1, agent version 2, and agent version 2 in a second experiment) got the same four answers.

The documentation agrees: the scope `baseline` reads "Only the session being replayed" (`docs/book/guides/tool-policies.md:58`) **[D]**.

### The agent side

- The lookup request has `tool_name`, `cache_key` and `occurrence` only (`openapi/openapi.json`, schema `ToolLookupRequest`) **[V]**.
- The pilot agent builds the request in its own code. It computes the key with `compute_tool_cache_key(tool_name, recorded_args)`. For the scope `baseline` it keeps one counter for each key and sends it as the occurrence. The counter increases only on a hit (`backend/app/recording/replay.py:149-162`) **[V]**.
- This file is part of the agent repo. So the lookup client is part of each agent version **[I]**.
- The function `compute_tool_cache_key` is in the `kitaru` package of the agent image (`backend/app/recording/replay.py:31`) **[V]**. ADR 0006 point 13 requires that package at the version of the server **[V]**.

So the answer on the server is the same, but the request is the same only if the new agent version makes the same tool call **[I]**:

- A different tool name or different arguments give a different key. The lookup is a miss (`docs/book/guides/tool-policies.md:90`) **[D]**.
- More calls with the same key than the baseline session recorded give a miss for each call after the last recorded one (`docs/book/guides/tool-policies.md:92`) **[D]** **[R]**.
- A miss follows `on_miss`: `fail` stops the Replay, `error_result` gives the agent an error (`backend/app/recording/replay.py:164-170`, `docs/book/guides/tool-policies.md:62-68`) **[V]** **[D]**. The Evalve backend refuses `on_miss: passthrough` (`src/evalve_backend/loops_api.py:139-143`) **[V]**.
- The documentation gives this limit: "History matching is guaranteed only within the same adapter implementation." (`docs/book/guides/tool-policies.md:84`) **[D]**.

A miss of this type is not new with agent versions. An override of the system prompt in stage 1 can also make the model call a tool with different arguments **[I]** (`docs/book/guides/tool-policies.md:68` **[D]**). What is new: a commit can change the code that makes the request.

## 4. What was run

**Setup.** A new virtual environment with `kitaru[server]==0.27.6` from PyPI, Python 3.12. The script in the appendix. `PYTHONPATH` pointed to `tests/` of the Kitaru clone at `96dfb82`, for the package `kitaru_test_support`. The script builds the services with `build_replay_services()` (`tests/kitaru_test_support/services.py:408`). That function connects the real `ExperimentService` and `ReplayService` to in-memory repositories.

**What this run shows and does not show.** It runs the service code and the request models of the published package. It does not run the SQL repositories, the HTTP routes, a worker or an agent.

**Result.** All checks passed. The output:

```
check 1: same experiment, no override: run 1 on v1, run 2 on v2 -> accepted
check 2: second experiment, no override, run on v2 -> accepted
check 3+4 [v1]: task agent version = run agent version; lookups (occ 0,1,2,None) = [{'result': 'first'}, {'result': 'second'}, None, {'result': 'second'}]
check 3+4 [v2]: task agent version = run agent version; lookups (occ 0,1,2,None) = [{'result': 'first'}, {'result': 'second'}, None, {'result': 'second'}]
check 3+4 [exp-1 on v2]: task agent version = run agent version; lookups (occ 0,1,2,None) = [{'result': 'first'}, {'result': 'second'}, None, {'result': 'second'}]
check 4: the three replays read the same results from the baseline session
check 5: version of a different agent -> refused: AgentVersionAgentMismatch
check 6a: version without tool_policies capability -> refused: The agent version does not support replay tool policies
check 6b: version without overrides capability, experiment override null -> accepted, run 3
check 6c: same version, experiment override {} (empty object) -> refused: The agent version does not support replay overrides
check 7a: experiment create body with agent_version_id -> refused: extra_forbidden ('agent_version_id',)
check 7b: run create body without agent_version_id -> refused: missing ('agent_version_id',)
ALL CHECKS PASSED
```

In the checks, the baseline session was recorded on agent version 1. It holds two completed `search` calls with one key ("first", "second") and one call with a different key. The tool policy of each experiment is `history` with the scope `baseline` and `on_miss: fail`.

## 5. Limits for the decision tickets

Each point is a fact that a later decision must not ignore. None of them changes the two answers.

1. **The new agent version must belong to the same Kitaru agent.** The experiment, the cohort version and the agent version must have one agent (`experiment_service.py:470-478`) **[V]** **[R]**. An agent version for a commit must be registered below the agent of the Loop.
2. **The new agent version needs a run spec and the capability `tool_policies`.** A run with a `history` policy is refused on an agent version whose runtime capabilities have `tool_policies: false` (`replay_config.py:174-179`) **[V]** **[R]**. The server checks this when the run starts, not when the agent version is registered **[V]**.
3. **Send no `override` field. Do not send `{}`.** See section 2. The backend does this today (`executor.py:142-143`) **[V]**. Its check of an existing experiment treats null and `{}` as equal (`executor.py:159`) **[V]**.
4. **Kitaru stores no code for an agent version.** An agent version is a command, a working directory, environment variables, secrets and hooks (`agent_version.py:118-129`) **[V]**. The worker that claims the agent task runs that command in its own files (`src/kitaru/worker/handlers/agent.py:49-58`) **[V]**. Kitaru does not check that the worker has the code of the agent version **[I]**.
5. **The Loop task is started from the image of the pinned agent version.** The backend reads the image digest from the run spec of the agent version of the Loop (`src/evalve_backend/fargate_loop_tasks.py:148-153`, `src/evalve_backend/loop_tasks.py:32-44`) **[V]**. In stage 2 each Experiment has its own commit, and ADR 0006 point 13 gives each commit its own agent image. A decision ticket must say which Loop task runs the Replays of an agent version that is not the pinned one **[I]**. This note did not examine the Supervisor or the Assignment route.
6. **An agent task has a label for its agent version.** A worker with a claim for one agent version does not claim the agent tasks of a different agent version, and the scope of a worker is fixed when it registers. Both facts are **[V]** in the earlier note `kitaru-claim-scopes-for-a-loop-task.md`, section 1, on the branch `research/kitaru-claim-scopes-for-a-loop-task`. They were not checked again here. The label itself was checked (section 1) **[V]** **[R]**.
7. **The backend pins one agent version for a Loop today.** The preflight finds one agent version (`src/evalve_backend/preflight.py:44-63`) **[V]**. Each Run plan uses it (`src/evalve_backend/steps.py:318`, `src/evalve_backend/loops_api.py:405`) **[V]**. The table `runs` already has `agent_version_id` for each Run (`src/evalve_backend/migrations.py:64`) **[V]**. The search for a run to adopt already compares the agent version of the Run (`executor.py:174`) **[V]**.
8. **The check of the run spec covers the pinned agent version only.** Before each Run, the backend compares a hash of the run spec and the capabilities with the hash from the preflight (`steps.py:426-434`, `preflight.py:29-32`) **[V]**. Kitaru lets each account replace the run spec of an agent version at each time, also after a run used it (`src/kitaru/server/application/services/agent_version_service.py:132-169`) **[V]**. So "one agent version for one commit" is not fixed by Kitaru. An agent version for each Experiment needs its own hash **[I]**.
9. **An agent version that a run used cannot be deleted** (`agent_version.py:46-56`, `agent_version_service.py:171-185`, `src/kitaru/server/adapters/db/orm/experiment_run.py:86-90`) **[V]**. Each Experiment of stage 2 leaves one agent version on the server while its run exists **[I]**.
10. **The cost estimate reads the recorded agent version.** The preflight uses the recorded costs only when each session of the cohort version ran on the agent version of the Loop (`preflight.py:88-96`) **[V]**. The estimate of a Run groups the Experiments by the `model` of the override, and an Experiment with no `model` counts as the control model (`src/evalve_backend/loop_rules.py:183-195`) **[V]**. With no override, each Experiment counts as the control model. The rule does not see a commit that changes the model or the cost of the agent **[I]**.
11. **The lookup client is agent code.** See section 3. If a commit changes `backend/app/recording/replay.py`, the tool names, the arguments of a tool or the way the agent captures the arguments, the lookups of that Experiment can miss, and the Experiment then fails for a reason that is not the prompt **[I]**. ADR 0006 point 5 permits only prompt text files in v1, so a Loop cannot make such a commit **[I]**. A person can make one on the base branch.
12. **A prompt change can also cause a miss.** The model can call a tool with different arguments, or more times than the baseline session recorded (section 3). With `on_miss: fail` the Replay fails. This is the same in stage 1 **[I]**.
13. **The baseline session is read at the time of the lookup.** A write to an imported session between two Runs changes what a lookup reads (earlier note, section 3; [sc-441](https://app.shortcut.com/team-4-1/story/441)). The agent version does not change this **[I]**.
14. **One Kitaru experiment for each Experiment is a choice of Evalve, not a rule of Kitaru.** With no override, each Kitaru experiment of a Loop has the same tool policy and the same evaluators. Kitaru also accepts one experiment with a run for each agent version (section 2) **[V]** **[R]**. ADR 0006 point 7 uses one Kitaru experiment for each Experiment, and the commit trailer names its ID.

## Not verified

- Behaviour on a live server. A run on a second agent version was not started on the Evalve deployment. Only a live Run can confirm the full path: the backend, the server, the Loop task, the worker and the agent.
- The SQL of the lookup on PostgreSQL. It was read, not run. The Kitaru repository has tests for it (`tests/server/test_replays_api_pg.py`), which were not run.
- That the pilot agent and the server compute the same key for the same tool call. The earlier note lists this as open, and it stays open.
- That no other server code reads the agent version of a run during a lookup. The search covered `replay_service.py`, `session_node_repository.py` and the replay routes.
- The version of the Kitaru server that is deployed now. It was read from the pin in `evalve-deploy`, not from the server.
- How the Supervisor selects the worker for an agent task, and which claims its workers use. See point 5 and point 6 of section 5.

## Appendix: the script of section 4

Run with `PYTHONPATH=<kitaru clone>/tests python check_second_agent_version.py`, in an environment that has `kitaru[server]==0.27.6`.

```python
"""Runs Kitaru service code against its in-memory test fakes. No server, no database, no network."""

import asyncio
import uuid

import pydantic

from kitaru.api_models.v1.experiment import ExperimentCreateRequest
from kitaru.api_models.v1.experiment_run import ExperimentRunCreateRequest
from kitaru.api_models.v1.replay import BaselineEvaluationMode
from kitaru.api_models.v1.replay_config import HistoryScope, ToolPolicyOnMiss
from kitaru.api_models.v1.session import SessionOrigin, SessionStatus
from kitaru.api_models.v1.session_node import NodeStatus, NodeType
from kitaru.cache_keys import compute_tool_cache_key
from kitaru.server.application.models.auth import AuthContext
from kitaru.server.application.models.experiment import ExperimentCreate
from kitaru.server.application.models.experiment_run import ExperimentRunCreate
from kitaru.server.application.models.plugin import EvaluatorConfigInput
from kitaru.server.domain.account import Account
from kitaru.server.domain.agent_version import AgentVersionAgentMismatch, RunSpec, RuntimeCapabilities
from kitaru.server.domain.base import ValidationError
from kitaru.server.domain.payload import Payload
from kitaru.server.domain.plugin import PluginKind, ScriptPluginSource
from kitaru.server.domain.replay_config import HistoryConfig, ReplayOverride, ToolPolicy
from kitaru.server.domain.task import AgentTask
from kitaru_test_support import (
    build_replay_services, build_session_node, create_agent, create_agent_version, create_blob,
    create_cohort, create_cohort_version, create_plugin, create_session,
)

ACCOUNT = Account(id=uuid.uuid4(), name="ann")
ACTOR = AuthContext(account=ACCOUNT)
BASELINE_HISTORY = ToolPolicy(default=HistoryConfig(scope=HistoryScope.BASELINE, on_miss=ToolPolicyOnMiss.FAIL))


def node(session_id, index, key, outputs):
    return build_session_node(
        session_id, f"call-{index}", node_type=NodeType.TOOL_CALL, name="search", status=NodeStatus.COMPLETED,
        tool_name="search", cache_key=key, outputs=Payload.from_json(outputs),
    )


def run_create(cohort_version, version, mode=BaselineEvaluationMode.NONE):
    return ExperimentRunCreate(
        cohort_version_id=cohort_version.id, agent_version_id=version.id, baseline_evaluation_mode=mode)


async def main() -> None:
    s = build_replay_services()
    agent = await create_agent(s.agents, ACCOUNT.id)
    v1 = await create_agent_version(
        s.agent_versions, agent.id, ACCOUNT.id, run_spec=RunSpec(command="run.sh", env={"EVALVE_COMMIT": "aaa"}))
    v2 = await create_agent_version(
        s.agent_versions, agent.id, ACCOUNT.id, run_spec=RunSpec(command="run.sh", env={"EVALVE_COMMIT": "bbb"}))
    plugin = await create_plugin(s.plugins, ACCOUNT.id, kind=PluginKind.EVALUATOR, name="accuracy")
    blob = await create_blob(s.blobs, ACCOUNT.id, content=b"score")
    await s.plugins.create_version(
        plugin.id, ScriptPluginSource(blob_id=blob.id, entrypoint="score"), display_version=None)
    # The baseline session is recorded on v1. It holds two calls with one key, and one other call.
    baseline = await create_session(
        s.sessions, ACCOUNT.id, agent_id=agent.id, agent_version_id=v1.id,
        origin=SessionOrigin.RECORDED, status=SessionStatus.COMPLETED)
    key = compute_tool_cache_key("search", {"q": "refund"})
    other_key = compute_tool_cache_key("search", {"q": "invoice"})
    await s.session_nodes.upsert_batch(baseline.id, [
        node(baseline.id, 0, key, {"result": "first"}),
        node(baseline.id, 1, other_key, {"result": "invoice"}),
        node(baseline.id, 2, key, {"result": "second"}),
    ])
    cohort = await create_cohort(s.cohorts, ACCOUNT.id, agent.id)
    cohort_version = await create_cohort_version(s.cohort_versions, ACCOUNT.id, cohort.id, [baseline.id])
    evaluators = [EvaluatorConfigInput(evaluator="accuracy")]

    # Check 1: one experiment with no override, two runs on two agent versions.
    control, control_config = await s.experiment_service.create_experiment(
        ExperimentCreate(name="exp-0", agent_id=agent.id, tool_policy=BASELINE_HISTORY, evaluators=evaluators),
        actor=ACTOR)
    assert control_config.override is None
    runs = {}
    for label, version in (("v1", v1), ("v2", v2)):
        run, _ = await s.experiment_service.start_run(control.id, run_create(cohort_version, version), actor=ACTOR)
        assert run.agent_version_id == version.id
        runs[label] = run
    print("check 1: same experiment, no override: run", runs["v1"].number, "on v1, run",
          runs["v2"].number, "on v2 -> accepted")

    # Check 2: a second experiment with no override, its run on v2 (the stage 2 shape).
    candidate, candidate_config = await s.experiment_service.create_experiment(
        ExperimentCreate(name="exp-1", agent_id=agent.id, tool_policy=BASELINE_HISTORY, evaluators=evaluators),
        actor=ACTOR)
    assert candidate_config.override is None
    run_c, _ = await s.experiment_service.start_run(candidate.id, run_create(cohort_version, v2), actor=ACTOR)
    assert run_c.agent_version_id == v2.id and run_c.number == 1
    runs["exp-1 on v2"] = run_c
    print("check 2: second experiment, no override, run on v2 -> accepted")

    # Check 3: the agent task of each replay carries the agent version of its run.
    # Check 4: baseline lookups give the same results for each replay.
    lookups = {}
    for label, run in runs.items():
        replays = await s.replays.list_by_experiment_run(run.id)
        assert len(replays) == 1
        replay = replays[0]
        assert replay.baseline_session_id == baseline.id
        tasks = [t for t in await s.tasks.list_by_job(replay.job_id) if isinstance(t, AgentTask)]
        assert len(tasks) == 1 and tasks[0].agent_version_id == run.agent_version_id
        assert str(run.agent_version_id) in tasks[0].labels.values()
        results = []
        for occurrence in (0, 1, 2, None):
            hit = await s.replay_service.tool_lookup(replay.id, "search", key, occurrence, actor=ACTOR)
            results.append(None if hit is None else hit.result)
        assert await s.replay_service.tool_lookup(replay.id, "search", "c" * 64, 0, actor=ACTOR) is None
        lookups[label] = results
        print(f"check 3+4 [{label}]: task agent version = run agent version; "
              f"lookups (occ 0,1,2,None) = {results}")
    assert lookups["v1"] == lookups["v2"] == lookups["exp-1 on v2"]
    assert lookups["v1"] == [{"result": "first"}, {"result": "second"}, None, {"result": "second"}]
    print("check 4: the three replays read the same results from the baseline session")

    # Check 5: an agent version of a different agent is refused.
    other_agent = await create_agent(s.agents, ACCOUNT.id, name="other")
    foreign = await create_agent_version(
        s.agent_versions, other_agent.id, ACCOUNT.id, run_spec=RunSpec(command="run.sh"))
    try:
        await s.experiment_service.start_run(control.id, run_create(cohort_version, foreign), actor=ACTOR)
        raise SystemExit("check 5 FAILED")
    except AgentVersionAgentMismatch as error:
        print("check 5: version of a different agent -> refused:", type(error).__name__)

    # Check 6: runtime capabilities.
    no_tools = await create_agent_version(
        s.agent_versions, agent.id, ACCOUNT.id,
        run_spec=RunSpec(command="run.sh", runtime_capabilities=RuntimeCapabilities(tool_policies=False)))
    try:
        await s.experiment_service.start_run(control.id, run_create(cohort_version, no_tools), actor=ACTOR)
        raise SystemExit("check 6a FAILED")
    except ValidationError as error:
        print("check 6a: version without tool_policies capability -> refused:", error)
    no_overrides = await create_agent_version(
        s.agent_versions, agent.id, ACCOUNT.id,
        run_spec=RunSpec(command="run.sh", runtime_capabilities=RuntimeCapabilities(overrides=False)))
    run_n, _ = await s.experiment_service.start_run(control.id, run_create(cohort_version, no_overrides), actor=ACTOR)
    print("check 6b: version without overrides capability, experiment override null -> accepted, run", run_n.number)
    empty, empty_config = await s.experiment_service.create_experiment(
        ExperimentCreate(name="exp-empty-override", agent_id=agent.id, override=ReplayOverride(),
                         tool_policy=BASELINE_HISTORY, evaluators=evaluators),
        actor=ACTOR)
    assert empty_config.override is not None
    try:
        await s.experiment_service.start_run(empty.id, run_create(cohort_version, no_overrides), actor=ACTOR)
        raise SystemExit("check 6c FAILED")
    except ValidationError as error:
        print("check 6c: same version, experiment override {} (empty object) -> refused:", error)

    # Check 7: the request models.
    try:
        ExperimentCreateRequest.model_validate({
            "name": "x", "agent_id": str(agent.id), "evaluators": [{"evaluator": "accuracy"}],
            "agent_version_id": str(v2.id)})
        raise SystemExit("check 7a FAILED")
    except pydantic.ValidationError as error:
        print("check 7a: experiment create body with agent_version_id -> refused:",
              error.errors()[0]["type"], error.errors()[0]["loc"])
    try:
        ExperimentRunCreateRequest.model_validate({"cohort_version_id": str(cohort_version.id)})
        raise SystemExit("check 7b FAILED")
    except pydantic.ValidationError as error:
        print("check 7b: run create body without agent_version_id -> refused:",
              error.errors()[0]["type"], error.errors()[0]["loc"])
    print("ALL CHECKS PASSED")


asyncio.run(main())
```
