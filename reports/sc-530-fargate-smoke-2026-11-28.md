# sc-530: real agent and Supervisor on Fargate

Run date: 2026-11-28. Story: https://app.shortcut.com/team-4-1/story/530.

All 15 acceptance criteria have recorded results and are checked in Shortcut.
The missing-Supervisor classification assumption below requires a decision
in sc-271 before implementation.

## Scope

The test used the deployed Terraform resources in `us-east-1`: ECS cluster
`evalve`, its execution role, `/evalve/loop-task`, the public subnet and the
Loop task security group. Tasks had a public IP, TCP 443 egress, no ingress,
and no task role. Task definitions specified Linux/X86_64, 1,024 CPU units,
4,096 MiB, UID 1000, `initProcessEnabled=true` and `stopTimeout=120`.

The real StudyBot image was built with `evalve build --no-push` from
`evalve-app/JavaScript-chatbot` commit `91297dd`, with the Supervisor from
`evalve-deploy` commit `8620a14`. The Operator pushed the disposable image:
`sha256:855ae85ff45c7b67972c72c12e3d815db000a9c70d15afe49fd4635bb8637686`.

The smoke used an isolated synthetic agent, versions, cohort and evaluator.
Existing pilot versions and the sc-281 setup were not changed. The agent ran
its actual `/app/.venv/bin/python -m app.kitaru_entry` command, with a synthetic
prompt asking for `SC530_OK`, model `gpt-4o-mini`, and no tool calls. The
evaluator imported `packaging==25.0` through its PEP 723 inline dependency.
This exercises infrastructure and agent imports; it does not size arbitrary
agents or a full retrieval workload.

A temporary authenticated fixed-reply poll service ran on the existing host.
Each Assignment carried a distinct job-scoped Kitaru worker. Task overrides
contained the eight Supervisor variables. Shorter timers bounded the smoke
tests; they are not proposed production defaults. Resource checks used an
in-process sampler around the unchanged Supervisor. Cleanup probes used
temporary hooks on isolated agent versions; the image source was unchanged.

## Results

| Check | Observed result |
| --- | --- |
| Task definition overrides | The explicit diagnostic entryPoint ran instead of the image command. A second task ran as UID 65534 instead of image UID 1000. Both exited 0. |
| Locked image | UID 1000 wrote `/tmp/evalve`; the required pruned `find / -xdev ... -writable -print` returned no paths. |
| Runtime writable directories | `find /dev /run -type d -writable` returned only `/dev/mqueue` and `/dev/shm`. `/dev/shm` capacity was 4,071,772,160 bytes in the UID 1000 diagnostic task. |
| Real Replay and inline evaluator | Initial single-Replay Run completed 1/1; the first ten-worker Run completed 10/10. All evaluator results passed. |
| Ten-worker memory | Second ten-worker Run completed 10/10. Cgroup high-water usage: 1,475,563,520 bytes (1.374 GiB), including the sampler and filesystem cache. |
| Sequential memory | Twenty single-Replay Runs completed on the same task. Sampled per-Run peaks were 200,593,408–285,171,712 bytes; low samples were approximately 50–59 MiB. Runs 8–20 stayed near a 58–59 MiB low point. No continuing large accumulation was observed over these twenty Runs. |
| Disk | Sampler observed all ten private directories. Maximum sampled logical size was 86,016 bytes below `/tmp/evalve/replays` and 735,830 bytes in the shared cache during the measured ten-worker Run. These are `du -sb` logical sizes, not allocated filesystem blocks. |
| Run-boundary sweep | A hook created an inherited-environment child, an escaped child with an empty environment, a shared-memory file and a POSIX message queue. The next Run's sweep killed the remaining escaped process and removed two runtime entries. The next hook found both previous PIDs absent from `/proc` and both markers absent. |
| Forced worker death | A separate hook killed its actual worker with SIGKILL (worker exit -9). At the next Run boundary the sweep again killed one surviving escaped child and removed two entries. Both previous child PIDs were absent, consistent with init reaping them, and the next Replay and evaluator passed. |
| Stop during CLI startup | Ten worker processes received the stop before installing handlers and exited -15. Supervisor exited 0 approximately 1.034 s after its SIGTERM event. This intentionally interrupted Run was canceled. |
| Stop after an agent claim | Exactly one CLI `draining` event with reason `sigterm`, no `canceling` event, worker exit 143. Supervisor SIGTERM-to-exit was 16.304 s, below 120 s. The running agent task completed, but its follow-up result evaluator was not claimed; the incomplete Run was explicitly canceled. A drain does not guarantee completion of a Run. |
| Idle exit | Supervisor start to idle exit: 15.263 s with a 15 s configured idle timeout; exit 0, `EssentialContainerExited`, task STOPPED. |
| Idle billing duration | Image pull start to task STOPPED: 67.802 s, implying 68 billed compute seconds under published Fargate Linux rounding/minimum rules. This is a calculation from ECS timestamps, not an invoice line item. |
| Missing Supervisor file | `EssentialContainerExited`; stoppedReason `Essential container in task exited`; container reason absent/null; exit code 2. Log: Python could not open `/opt/evalve/supervisor.py` (ENOENT). |
| Failed image pull | `TaskFailedToStart`, `CannotPullContainerError`, nonexistent digest, seven manifest retries. First pull timestamp to STOPPED: 85.775 s. No container exit code or reason. |
| Instance role, tagged RunTask | The real EC2 instance role started a task with `evalve:loop` and `evalve:attempt` tags. No IAM policy was modified. |
| Missing PassRole | `AccessDeniedException`: the instance role was not authorized for `iam:PassRole` on the deliberately disallowed role. |
| Invalid task definition | `ClientException: TaskDefinition not found.` |
| TagResource | Tagged RunTask succeeded with the deployed conditional grant. AWS documents that tag-on-create also requires `ecs:TagResource`; the smoke did not remove live IAM permissions to test its absence. |

There were 26 completed Runs containing 44 completed Replays, all passing their
evaluator. Three additional Runs were intentionally interrupted for startup
stop, forced worker death, and claimed-worker draining. They were canceled,
not counted as successful Runs.

## Startup measurements and defaults

Times below start immediately before the local `RunTask` CLI invocation.
The first poll is from the authenticated stand-in's timestamp log, excluding
the earlier manual endpoint probe. Claim timestamps come from Kitaru tasks.

| Task | Image pull | RunTask to first poll | RunTask to first claim |
| --- | ---: | ---: | ---: |
| Idle | 13.603 s | 30.727 s | — |
| Initial real Replay | 3.082 s | 18.253 s | 19.517 s |
| Measured ten-worker Run | 3.697 s | 26.415 s | 40.072 s |
| Forced-worker-death test | 10.421 s | 25.056 s | 26.390 s |

The filesystem diagnostic image pull took 14.121 s. These observations support
retaining sc-283's defaults: 1,024 CPU units, 4,096 MiB, maximum ten Replays,
and a conservative 300 s start grace. No production setting override is
recommended from this synthetic sample. Shorter smoke-test poll, idle and
lifetime values only bounded the test duration; they do not validate a
24-hour soak or replace the documented production timers.

## Input needed by sc-271

The current missing-Supervisor rule assumes that the container cannot start
because its entrypoint is absent. In the actual task definition the entrypoint
is Python, which exists; the absent Supervisor is an argument. Python starts
and exits 2. The ECS stop fields are generic and cannot uniquely identify that
missing file. A generic `EssentialContainerExited`/exit-2 match would
misclassify other failures. The backend story needs an explicit launch
signal/check or a revised classification rule. Only the CloudWatch log named
the missing path in this smoke test.

The worker drain behavior also matters to sc-271: a ready worker stops taking
new tasks, so a result evaluator can remain pending after its agent task
finishes. Such an interrupted Run must be handled as incomplete.

## Cleanup

All nine recorded tasks stopped; no running task remains with the smoke-test
`startedBy`. Nine task-definition revisions were deregistered and submitted
for deletion. AWS returned `DELETE_IN_PROGRESS`, retaining metadata while task
history ages out; no active definition remains. Both test image indexes and
their four associated child manifests were deleted from ECR; the repository
had zero remaining images. The three exact local smoke image references were
removed too.

The temporary poll service, Caddy route snippet and `/run/evalve-sc530` were
removed. Caddy, Kitaru and the backend remained active; the public Kitaru and
backend health checks both returned HTTP 200.

The isolated Kitaru experiment, jobs, cohort, 55 sessions, versions, evaluator,
evaluator blob and copied model secret were deleted; the disposable agent was
hidden through the supported delete endpoint. Follow-up reads of the secret,
cohort and evaluator returned 404, and the isolated agent's session list was
empty. Existing pilot data was preserved. Audit logs remain in the existing
CloudWatch log group.

Final audit: zero running smoke tasks, zero active smoke task definitions,
zero ECR images, both temporary poll units stopped and TCP port 8130 closed.
The local disposable fixture directory, token/override files and temporary
test logs/scripts were removed after exporting the sanitized evidence.

Run summaries, first claims, measurements and cleanup responses are in the
adjacent `sc-530-fargate-smoke-2026-11-28.json` evidence file. Repeated per-task
records and per-Replay score details were omitted; each Run retains its job
and worker IDs, status, counts and aggregate pass rates. The evidence was
checked against known credential values before export. Shortcut contains the
numbered results and
the downstream inputs for sc-283, sc-508 and sc-271. The missing-Supervisor
classification assumption in sc-271 needs review before implementation.

## Trace references

CloudWatch stream format: `/evalve/loop-task`, `sc530/loop-task/<task-id>`.

| Test | ECS task ID |
| --- | --- |
| Filesystem | `5b9d0ae0cea64d389425bfa8eed0e85f` |
| UID override | `fc9e223c68bb44a1b3ba493d4feb99c0` |
| Idle | `7f000255adf243fcb60d284d69b3eb17` |
| Missing Supervisor | `51f4356273bc433ab77da4fc17e4402f` |
| Failed pull | `3e0043ab5b5b4120b07c358ec0d3c576` |
| Initial real Replays | `dbea4a42c04f4003a10610d9c6e8cc64` |
| Measured runs | `971ae9d5642f4a7991d5b07c3eee9d1d` |
| Instance-role task | `76d48304833144c8b98eaf6128cb7b1b` |
| Forced death and claimed-worker drain | `e948f3a8c20c4e30a889b1f9e9c9cbc9` |

Initial Kitaru Runs: `01a2246c-3873-7383-9956-a398f7367176` (single) and
`01a2246c-ecf0-71aa-9d61-1c3593182026` (ten concurrent). Measured ten-worker
Run: `01a22473-961c-7271-b81a-c64f21f04486`.

## References

- [Fargate pricing and duration rules](https://aws.amazon.com/fargate/pricing/)
- [ECS RunTask API](https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_RunTask.html)
- [ECS tag-on-create authorization](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/supported-iam-actions-tagging.html)
- [ECS task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)
