# Automatic PR review

The three main Evalve repositories (`evalve-ui`, `evalve-backend`, `evalve-deploy`)
use GitHub Actions and Codex to review ready pull requests into `main`. Shortcut is
read only: linked story descriptions and tasks supply acceptance criteria. Findings
stay in GitHub. No service or webhook backend needs to be deployed.

## Activate

1. Merge the `evalve-deploy` PR first; it includes the shared implementation and its
   own caller. Then merge the `evalve-ui` and `evalve-backend` caller PRs. Prefer a
   merge commit so the pinned implementation commit remains in main's ancestry.
   Callers pin the shared workflow and helpers to the same reviewed commit SHA.
   An implementation update requires updating both pins.
2. In GitHub organization **Settings → Secrets and variables → Actions**, create
   `OPENAI_API_KEY` and `SHORTCUT_API_TOKEN`. Give exactly these three repositories
   access. Repository-level Actions secrets of the same names also work. Use an
   OpenAI project key with API billing enabled and appropriate model access. Set a
   project budget/usage alert in OpenAI. The workflow has a 20-minute review timeout;
   it does not enforce a dollar cap.
3. Generate the Shortcut token at https://app.shortcut.com/settings/account/api-tokens
   for an account with access to workspace `team-4-1`. It is sent only to fixed
   Shortcut GET endpoints. Do not put tokens in source files, PRs, or chat.
4. Ensure organization/repository Actions policies allow the SHA-pinned actions and
   the reusable workflow in `evalve-app/evalve-deploy`. The workflow requests read
   access for review and `pull-requests: write` only for the separate feedback job.
   No personal GitHub token or GitHub secret is needed. If your policy blocks review
   submission by GitHub Actions, an administrator must permit it.
5. Open a small same-repository PR with `[sc-<id>]` in its title and its story URL in
   the body. Mark it ready for review. Confirm `Codex PR review` succeeds and posts a
   summary plus a COMMENT review at the current head SHA. Push a second commit and
   confirm the summary updates. Only then consider the rollout verified.

## Behavior and review policy

The caller triggers on opened, reopened, synchronized, edited, and ready-for-review
PRs. Drafts and forks are skipped. Both the initial and rerunning actors must have
write access. Concurrent runs for one PR cancel older runs. Editing the title/body
refreshes Shortcut context even when the head commit has not changed.

The prompt is `.github/codex/review-prompt.md`; its output contract is
`.github/codex/review-schema.json`. Edit these through a PR, then advance both SHA
pins in every caller. The default policy reports up to five strongly supported P1/P2
bugs, including acceptance-criteria gaps, authorization failures, data loss and API
breakage. It uses the target repo's base-commit coding standards, glossary and ADRs,
plus the canonical glossary/ADRs from a recorded `evalve-deploy/main` commit for UI
and backend reviews. A PR changing those documents supplies its new content as part
of the diff. Existing type/lint/format checks remain responsible for mechanical rules.

The model defaults to the pinned Codex CLI's default. A caller can set `model` to a
model available to its API project. No new dependency is installed from the PR.
The maintained `openai/codex-action` starts a protected API proxy in setup-only mode
and removes sudo access. The locked Codex SDK then runs with a read-only sandbox,
shell execution disabled, no approvals, and web search disabled. It receives the
context inline, buffers the CLI transcript, and publishes only the validated result.
The SDK's child process receives no raw OpenAI, GitHub or Shortcut key. SDK and CLI
are pinned to 0.172.0, respecting the existing seven-day npm release-age policy.

The review receives changed-file patches and full text for changed files up to
150 KB, linked story descriptions/tasks, and domain documents. It does not inspect
unchanged implementation files or story comments, and it never executes the PR's
code or tests. Missing text patches, omitted full content, truncated descriptions and
missing story links appear as coverage limits in the public summary. A finding must
point to an added line present in GitHub's patch; otherwise publishing fails. PRs
over 100 files, 800 KB of changed-file context, 1.2 MB combined context, or five story
links fail explicitly rather than presenting a partial review as complete.

The publisher checks the current head and base SHAs, draft status and open state
before writing. Inline feedback is attached to the reviewed commit. A rerun for the
same context does not duplicate its inline review. One bot-owned summary comment is
updated as commits/context change. Old inline comments stay attached to their original
commits. Feedback is advisory: no approvals, change requests, merges, branches or
Shortcut writes are performed by the reviewer.

## Privacy and trust boundaries

`pull_request_target` loads the caller from trusted base-branch code. The workflow
never checks out or runs PR code: a trusted helper reads it as JSON through GitHub's
API. Script and workflow references are pinned to an immutable reviewed commit.
Untrusted PR titles, branches, source and model output travel as environment variables
or JSON, never as interpolated shell commands. API destinations are fixed.

Shortcut's token is present only for the trusted context-collection step. It is absent
from Codex and the feedback job. The review job has no GitHub write permission; the
feedback job has no OpenAI or Shortcut secret and validates every inline location.
Checkout credentials are not persisted. Raw context, including Shortcut descriptions,
is never uploaded as an artifact or deliberately printed. Only public PR metadata is
retained as a one-day artifact. The prompt prohibits reproducing private Shortcut
prose in public feedback. As with any model review, inspect feedback for correctness
and unintended disclosure. This is not a complete audit or a guarantee of correctness.

## Test and troubleshoot

Run `npm ci --ignore-scripts --no-audit --no-fund --prefix .github/codex`, then
`node --test .github/codex/review.test.mjs` without credentials. The dedicated
`Check PR review helpers` workflow runs this suite when the shared tooling changes.

- `OPENAI_API_KEY`/`SHORTCUT_API_TOKEN` missing or HTTP 401: configure the Actions
  secrets, their repository access, and the account/project they belong to. A linked
  story with an unavailable token fails; a PR with no story is reviewed with an
  explicit acceptance-criteria coverage limit.
- HTTP 403: check Actions policies, token permissions, API/project model access and
  whether the actor has repository write access.
- Reusable workflow not found: merge the shared implementation first and check the
  caller's `uses` SHA and `review_ref` match the implementation commit.
- Finding outside an added line: inspect the model result; rerun or improve the prompt.
  The publisher deliberately refuses to place it on an unrelated line.
- PR changed during collection/review: rerun for the latest head/base; stale results
  are discarded. A base-branch update alone does not trigger a new run.
- No review on a draft/fork: this is intentional. Move a trusted change to a branch
  in the repository and mark it ready.
- Disable: disable the `Codex PR review` caller in each repository's Actions page,
  or remove its workflow through a PR. Remove the secret grants when retiring it.

References: [Codex Action](https://learn.chatgpt.com/docs/github-action),
[Shortcut API](https://developer.shortcut.com/api/rest/v3).
