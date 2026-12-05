# A passed Loop gets one draft PR from the Loop owner's coding agent

Status: accepted. Decided 2026-12-04.

For the draft PR of a passed Loop, this ADR replaces points 1, 3, 5, 7 and 11 of [ADR 0006](0006-an-experiment-of-a-loop-is-a-commit-and-an-agent-version.md). ADR 0006 has a dated note at those points, at point 12 and at two consequences. [ADR 0005](0005-the-instance-role-reads-three-named-secrets.md) has a dated note at point 10, and [ADR 0010](0010-a-loop-passes-on-the-mean-pass-k-of-the-cohort.md) at one consequence.

A Loop that ends `passed` leaves the winning system prompt only in Evalve. The Teammate must copy it into the agent repo by hand. ADR 0006 described a way to a draft PR in which the backend writes to GitHub through a GitHub App, each Experiment is a commit, and an allow-list names the prompt files. We decided that a Teammate can ask for a draft PR when the Loop starts, and that the coding agent of the Loop owner makes it with `git` and `gh` when the Loop ends `passed`. We chose this because the coding agent is already in the checkout of the agent repo and has the Teammate's rights, so Evalve needs no GitHub App, no GitHub credential and no GitHub code.

The terms Loop, Experiment, Control Experiment, Run, Confirmation, Winner, Mean pass^k, Target, Teammate, Loop owner, Coding agent, Evalve backend, Evalve MCP, Evalve dashboard, Agent image and Draft PR are in `GLOSSARY.md`.

## Decision

### The flow

1. **The opt-in.** The Teammate checks "Create a draft PR" on New Loop in the Evalve dashboard. The checkbox is off by default. The coding agent starts the Loop with `draft_pr: true`.
2. **The refusal at the start.** If the Loop is opted in and the pinned agent version records no source commit (the commit that it was built from, point 10), the start call refuses before any Run and says what is missing.
3. **No GitHub action before the end.** The coding agent polls `evalve_loop_status` as before. An intermediate target hit causes no GitHub action.
4. **The instruction.** When the Loop is `passed` (after the Confirmation) and opted in, the status reply tells the coding agent of the Loop owner to make the draft PR. The Teammate issues no second command.
5. **The work of the coding agent.** The coding agent uses `git` and `gh` in the checkout of the agent repo, with the Teammate's own GitHub login. It makes the branch `evalve-loop-<loop_id>` at the source commit. It changes the code or the text file so that the system prompt of the agent is the winning prompt. It makes one commit, pushes without force, and opens one draft PR.
6. **The report.** The coding agent reports the branch, the commit and the PR URL, or the reason for no PR, with the tool `evalve_loop_record_draft_pr`. The Evalve backend stores the report on the Loop. The Loop stays `passed` in each case.

### Who does what

7. **Who writes to GitHub.** Only the coding agent of the Loop owner, with `git` and `gh` and the Teammate's own login. The Evalve MCP and the Evalve backend have no GitHub code and no GitHub credential. There is no GitHub App. The reason: the coding agent is already in the checkout and has the Teammate's rights. A GitHub App or a backend credential is one more part to install and to protect.
8. **An Experiment stays an override.** For the draft PR, an Experiment needs no commit: it stays an override, as in stage 1 of ADR 0006. Git is used only at the end of a `passed` Loop. Whether an Experiment becomes a commit (stage 2 of ADR 0006) is a separate decision, which this ADR does not make.
9. **The build.** The MCP tool `evalve_agent_build` is the Teammate's way to build an agent image. It calls the existing build and publish code of the `evalve` package (this repo) in its own process, through a pinned git dependency. The code stays in this repo, and `evalve build` stays in the CLI.
10. **What the coding agent is told.** The agent version already records the commit that it was built from (`EVALVE_COMMIT` in `run_spec.env`), so no new value is recorded at the build. This commit is the source commit. The backend passes it in the Loop status as `source_commit`. No repo name and no prompt file are recorded.
11. **Where the prompt is.** In a text file or in code. Both are permitted, because a coding agent can change code. There is no allow-list of paths. The coding agent finds the place and makes the change. A Winner with no prompt change gets no PR, and the report gives the reason.
12. **A Winner that changes the prompt and the model** gets the prompt-only PR. The PR body names the model.

### The branch and the PR

13. **The target of the PR.** The default branch of the repo, if it contains the source commit. If not, the one remote branch that contains the source commit. If several branches contain it, or none, the coding agent asks the Teammate.
14. **An existing branch.** The coding agent never pushes with force. It uses an existing `evalve-loop-<loop_id>` branch only if that branch holds exactly the one expected commit. If not, it reports the reason.
15. **An existing PR.** Before it makes a PR, the coding agent looks for a PR on the branch. If one exists, it checks it and reports it. It does not make a second PR.
16. **Who checks the PR.** The coding agent. The backend checks only the shape of the report. No program checks the contents of the PR: the PR is a draft, and a person reviews it.
17. **The PR title.** `Evalve Loop: <agent-name>, <loop-id>`.
18. **The PR body.**
    * Loop: the name and the id.
    * Agent: the name, the id, the agent version id and the source commit.
    * Cohort: the version id, the number of sessions, and the session ids in a collapsed list.
    * Evaluators: each by its reference.
    * Result: the Experiment number of the Winner, the mean pass^k of the Control Experiment and of the Winner, the target, and the model when the Winner changed it.
    * Prompt change: a short summary by the coding agent.
    * Loop narrative: one line for each Experiment with its number, its change text and its mean pass^k, then a few sentences by the coding agent.

### The names

19. **The names that the backend, the Evalve MCP and the Evalve dashboard share.**

    | Thing | Name |
    |---|---|
    | Start field | `draft_pr`, `false` when omitted |
    | Status fields on the Loop | `source_commit`, `agent_name`, `draft_pr` |
    | The record | `{state, reason?, branch?, commit?, url?}`; `state` is `opened`, `not_created` or `failed` |
    | Route | `PUT /evalve/v1/loops/{loop_id}/draft-pr`, Loop owner only |
    | MCP tools | `evalve_agent_build`, `evalve_loop_record_draft_pr` |
    | Branch | `evalve-loop-<loop_id>` |

20. **The states of the record.** `opened` and `not_created` are final. `failed` is tried again: the status reply gives the instruction again at the next status call of the Loop owner.

## Considered options

* **The backend writes to GitHub through a GitHub App** (ADR 0006 point 1). Rejected: a GitHub App or a backend credential is one more part to install and to protect, and the coding agent already has the Teammate's rights in the checkout.
* **Each Experiment is a commit** (ADR 0006 point 7). Rejected for the draft PR: an Experiment stays an override, and git is used only at the end of a `passed` Loop.
* **An allow-list of prompt text files** (ADR 0006 point 5). Rejected: a prompt in code is permitted, because a coding agent can change code.
* **A record of the repo or of the prompt file on the agent version.** Rejected: the agent version already records its source commit.
* **A program that checks the contents of the PR.** Rejected: the PR is a draft, and a person reviews it.

These are out of scope of this decision:

* A GitHub App, or any GitHub credential on the Evalve backend.
* GitHub code in the Evalve MCP.
* Moving the build code out of this repo, or removing `evalve build` from the CLI.
* A hosted MCP, a build service on AWS, and a separate build skill.
* A change to the pilot agent.
* Merging the PR, or marking it ready for review.

## Consequences

* The backend does not guarantee the PR. The PR needs a connected coding agent of the Loop owner, in a checkout of the agent repo that has the source commit, with a `gh` login that can push.
* The coding agent makes the change with its judgement. This matters most when the code builds the prompt at run time from parts.
* The backend trusts the report of the Loop owner's coding agent. It checks the shape of the branch, the commit and the URL, and does not call GitHub.
* Any Kitaru account that can edit the agent version can change `EVALVE_COMMIT`.
* The `evalve_agent_build` call lasts as long as the image build. A coding agent with a short tool time limit stops waiting before the build ends.
* The build runs in the directory where the Evalve MCP was started. That directory must be the agent repo.
* A draft PR in a private repo needs a GitHub plan that permits draft PRs.
* This ADR does not reopen the security decision of ADR 0006 or ADR 0005. The security consequence of ADR 0006 is about code that a Loop task runs. An Experiment stays an override on one pinned agent version, and the prompt change in code is only in a draft PR, which no Loop runs and which a person reviews.
* Automated tests cover the backend, the Evalve MCP and the Evalve dashboard. No automated test runs `git` or `gh`, and none opens a PR. The release has one check by hand: one real draft PR on a test repo.
