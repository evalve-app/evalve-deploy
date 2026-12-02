# Research: can the GitHub App do what sc-255 assumes?

Researched 2026-12-01. Ticket [sc-586](https://app.shortcut.com/team-4-1/story/586), epic "04 Git flow". The question comes from [ADR 0006](../adr/0006-an-experiment-of-a-loop-is-a-commit-and-an-agent-version.md) and from story [sc-255](https://app.shortcut.com/team-4-1/story/255) "GitHub App for the agent repo".

This research is read-only. Nothing was created on GitHub: no App, no branch, no commit, no PR, no rule.

## How to read this file

Each claim has one of these marks:

* **[docs]** The linked GitHub page says this.
* **[inferred]** The claim follows from the docs, but no page says it directly.
* **[test]** Only a test on the real repo can confirm the claim. The section "Needs a test on the real repo" collects these claims.

The REST reference pages show the status codes of each endpoint. The permission sets of each endpoint come from the data files of the public repository `github/docs`, which GitHub uses to build the reference pages. The API version of the pages was `2026-03-10`.

## Summary

| # | Assumption | Verdict |
|---|---|---|
| 1 | The Git database API makes a commit with full file content on a branch, with no clone | **True with a condition.** It is three write calls, not one. |
| 2 | The same API makes a revert commit whose tree is the tree of the base SHA | **True.** |
| 3 | An installation access token can be limited to one repo, and it lives one hour | **True.** |
| 4 | A branch rule stops the App from a push to the default branch and from a merge, while the App can push to `loop/*` and open a draft PR | **True with a condition.** The rule must restrict who can update the branch. A rule that only requires a pull request does not stop a merge. The plan of the organization permits these features only while the repo is public. |
| 5 | The App cannot mark a draft PR as ready for review | **Not confirmed by the docs.** No permission and no rule removes this. Expect that the App can do it. |

## The agent repo today

These facts come from read-only calls to the GitHub API on 2026-12-01.

* `evalve-app/JavaScript-chatbot` is public. Its default branch is `main`.
* The organization `evalve-app` is on the plan GitHub Free.
* The repo has no ruleset, and `main` has no branch protection.

The plan matters for points 4 and 5. See "Plan limits" in point 4.

## 1. A commit with full file content, with no clone

**Verdict: true with a condition.** The Git database API can do it. The condition: it is a sequence of three write calls, and ADR 0006 says "one call".

The sequence for one Experiment commit:

1. Read the head of the branch: `GET /repos/{owner}/{repo}/git/ref/heads/loop/<id>`. A ref that does not exist gives 404. **[docs]** <https://docs.github.com/en/rest/git/refs#get-a-reference>
2. Read the tree SHA of the base commit: `GET /repos/{owner}/{repo}/git/commits/{base_sha}`. The response has `tree.sha`. The backend can do this one time for each Loop and store the value. **[docs]** <https://docs.github.com/en/rest/git/commits#get-a-commit-object>
3. Make the tree: `POST /repos/{owner}/{repo}/git/trees` with `base_tree` set to the tree SHA of the base commit, and one entry for each changed file: `path`, `mode` (`100644`), `type` (`blob`) and `content`. **[docs]** <https://docs.github.com/en/rest/git/trees#create-a-tree>
   * `content` holds the full new text of the file: "GitHub will write this blob out and use that SHA for this entry." No blob call is necessary. **[docs]**
   * With `base_tree`, each file that the request does not name stays as it is in the base tree. Without `base_tree`, the commit shows each other file as deleted. **[docs]**
4. Make the commit: `POST /repos/{owner}/{repo}/git/commits` with `message`, `tree` and `parents` (the head from step 1). The message can hold the trailer `Kitaru-Experiment: <id>`, because the message is free text. **[docs]** <https://docs.github.com/en/rest/git/commits#create-a-commit>
5. Move the branch: `PATCH /repos/{owner}/{repo}/git/refs/heads/loop/<id>` with `sha` and `force: false`. **[docs]** <https://docs.github.com/en/rest/git/refs#update-a-reference>

To make the branch the first time: `POST /repos/{owner}/{repo}/git/refs` with `ref: refs/heads/loop/<id>` and `sha` set to the base SHA. **[docs]** <https://docs.github.com/en/rest/git/refs#create-a-reference>

Facts about the sequence:

* The tree page says that the three steps are necessary: "you will need to commit the tree and then update a branch to point to the commit." **[docs]** <https://docs.github.com/en/rest/git/trees#create-a-tree>
* Steps 3 and 4 only make objects. The branch does not change before step 5. Thus a sequence that stops before step 5 leaves the branch as it was. **[inferred]**
* Permission: each write call (`POST git/blobs`, `POST git/trees`, `POST git/commits`, `POST git/refs`, `PATCH git/refs/{ref}`) needs "Contents" (write). Each read call needs "Contents" (read). Each call accepts an installation access token. **[docs]** <https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps#repository-permissions-for-contents>
* `POST git/refs` and `PATCH git/refs/{ref}` have a second permission set: "Contents" (write) and "Workflows" (write). **[docs]** Source data: <https://github.com/github/docs/blob/main/src/rest/data/fpt-2026-03-10/git.json>. The "Workflows" permission is for an App that must "access or edit Actions files in the `.github/workflows` directory". **[docs]** <https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app> The allow-list of ADR 0006 permits only prompt text files, so the App does not need "Workflows". **[inferred]**
* The docs give no size limit for `content` in a tree entry, and no encoding option. A blob call accepts `utf-8` or `base64`. **[docs]** <https://docs.github.com/en/rest/git/blobs#create-a-blob> For a `.md` or `.txt` prompt file, `content` in the tree entry is sufficient. **[inferred]**
* The backend must send the file mode. A file that is `100755` in the base tree becomes `100644` if the backend always sends `100644`. **[inferred]**

Two alternatives, for information:

* The GraphQL mutation `createCommitOnBranch` makes a commit and moves the branch in one call. It takes `expectedHeadOid` and the full content of each file in base64. It cannot set the author, and it cannot set a tree SHA: the parent is always the head of the branch. GitHub signs the commit "if supported". **[docs]** <https://docs.github.com/en/graphql/reference/commits#createcommitonbranch>
* `PUT /repos/{owner}/{repo}/contents/{path}` makes a commit in one call, but for one file only. **[docs]** <https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents>

## 2. A revert commit whose tree is the tree of the base SHA

**Verdict: true.**

* `POST /repos/{owner}/{repo}/git/commits` takes `tree`: "The SHA of the tree object this commit points to". It also takes `parents`. **[docs]** <https://docs.github.com/en/rest/git/commits#create-a-commit>
* The revert commit is: `tree` = the tree SHA of the base commit (step 2 of point 1), `parents` = the commit of the failed Experiment. Then `PATCH git/refs/heads/loop/<id>` with `force: false`. The update is a fast-forward, because the parent of the new commit is the head of the branch. **[inferred]**
* No tree call is necessary for the revert: the tree object already exists. Two write calls make the revert. **[inferred]**
* After the revert, the tree of the head of `loop/<id>` is the tree of the base SHA. Thus the next Experiment can use the same `base_tree`, and changes do not accumulate (ADR 0006 point 6). **[inferred]**
* Permission: "Contents" (write). **[docs]** <https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps#repository-permissions-for-contents>

## 3. An installation access token for one repo, with a life of one hour

**Verdict: true.**

* The call is `POST /app/installations/{installation_id}/access_tokens`, authenticated with a JWT of the App. **[docs]** <https://docs.github.com/en/rest/apps/apps#create-an-installation-access-token-for-an-app>
* One repo: "you can use the `repositories` or `repository_ids` body parameters to specify individual repositories that the installation access token can access." The token cannot get a repo that the installation does not have. **[docs]** Same page.
* Fewer permissions: the `permissions` body parameter limits the token. "The installation access token cannot be granted permissions that the app was not granted." **[docs]** Same page.
* Life: "Installation tokens expire one hour from the time you create them. Using an expired token produces a status code of 401 - Unauthorized". The response has `expires_at`. **[docs]** Same page.
* The installation itself can also be limited: the person who installs the App selects "Only select repositories". **[docs]** <https://docs.github.com/en/apps/using-github-apps/installing-your-own-github-app> sc-255 installs the App on the agent repo only. The `repositories` parameter is then a second limit.
* "The app will always have at least read-only access to all public repositories on GitHub." **[docs]** Same page.
* The JWT of the App can live 10 minutes at most. **[docs]** <https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-json-web-token-jwt-for-a-github-app>
* GitHub recommends a cache: "You should cache tokens that you create." A token can be revoked before it expires with `DELETE /installation/token`. **[docs]** <https://docs.github.com/en/apps/creating-github-apps/about-creating-github-apps/best-practices-for-creating-a-github-app>
* The length of a token is not fixed. Since 2026-04-27, GitHub moves installation tokens to a new format (`ghs_APPID_JWT`) that is not 40 characters long. The token module of sc-255 must not assume a length. **[docs]** <https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app>
* With an installation token, the result of a call "only depends on the app's permissions". **[docs]** <https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app>

## 4. A branch rule that stops a push to the default branch and a merge

**Verdict: true with a condition.** The four parts have different answers.

### 4a. The App can push to `loop/*`

**True.** "Contents" (write) permits `POST git/refs` and `PATCH git/refs/{ref}` (point 1). A branch protection rule or a ruleset applies only to the branches that it targets. **[docs]** <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets> The repo has no rule today, so nothing stops the push.

### 4b. The App can open a draft PR

**True.** `POST /repos/{owner}/{repo}/pulls` takes `draft: true`. It needs "Pull requests" (write) and accepts an installation access token. **[docs]** <https://docs.github.com/en/rest/pulls/pulls#create-a-pull-request> and <https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps#repository-permissions-for-pull-requests>

The same page says: "For organization-owned repositories, you must be a member of the organization that owns the repository to open or update a pull request." The docs do not say how this sentence applies to an App installation. **[test]**

### 4c. A rule stops a push of the App to the default branch

**True.** Three rules do it. The App must not be on the bypass list or on the push list.

* Ruleset rule "Restrict updates": "only users with bypass permissions can push to branches or tags whose name matches the pattern". **[docs]** <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets#restrict-updates>
* Ruleset rule "Require a pull request before merging": "You can require that all changes to the target branch be associated with a pull request." **[docs]** <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets#require-a-pull-request-before-merging>
* Branch protection setting "Restrict who can push to matching branches": "only users, teams, or apps that have been given permission can push to the protected branch." **[docs]** <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches#restrict-who-can-push-to-matching-branches>

A ruleset can target the default branch with `~DEFAULT_BRANCH`. A GitHub App is a possible bypass actor (`actor_type: Integration`), so the App bypasses a ruleset only if a person adds it to the list. **[docs]** <https://docs.github.com/en/rest/repos/rules#create-a-repository-ruleset>

The docs do not give the status code of a ref update that a rule refuses. **[test]**

### 4d. A rule stops a merge of a PR by the App

**True with a condition.** No permission can do this. Only a rule that restricts who can update the branch does it.

* `PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge` needs "Contents" (write) only. **[docs]** <https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps#repository-permissions-for-contents> Source data: <https://github.com/github/docs/blob/main/src/rest/data/fpt-2026-03-10/pulls.json>
* The App must have "Contents" (write) to make commits. Thus the App always has the permission to merge. **[inferred]**
* "Require a pull request before merging" alone is not sufficient. It stops the merge only while the PR has too few approvals. The author of a PR cannot approve it: "Pull request authors cannot approve their own pull requests." **[docs]** <https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/reviewing-changes-in-pull-requests/approving-a-pull-request-with-required-reviews> But after a person approves the PR, the rule is satisfied, and the merge call of the App can succeed. **[inferred]**
* A rule that restricts updates stops the merge. A merge of a PR is a push to the base branch: a branch protection rule applies "before a collaborator can push changes to a branch in your repository, including merging a pull request into the branch". **[docs]** <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches#about-branch-protection-rules> So "Restrict who can push to matching branches" without the App on the list, or the ruleset rule "Restrict updates" without the App on the bypass list, stops the merge call of the App. **[inferred]** No page says this for an App. **[test]**
* With "Restrict updates", each person who merges must be on the bypass list. The bypass mode "For pull requests only" makes this safe: the actor must open a pull request and can then "bypass any branch protections and merge that pull request". **[docs]** <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository#granting-bypass-permissions-for-your-branch-or-tag-ruleset>
* With branch protection, "People and apps with admin permissions to a repository are always able to push to a protected branch". The App must not get the "Administration" permission. **[docs]** <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches#restrict-who-can-push-to-matching-branches>
* A draft PR cannot be merged: "Draft pull requests cannot be merged". **[docs]** <https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/proposing-changes-to-your-work-with-pull-requests/about-pull-requests#draft-pull-requests> This is not a control against the App, because of point 5.

### Plan limits

The organization is on GitHub Free, and the agent repo is public.

* Rulesets: "available in public repositories with GitHub Free and GitHub Free for organizations, and in public and private repositories with GitHub Pro, GitHub Team, and GitHub Enterprise Cloud." **[docs]** <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets> (the box "Who can use this feature?"). Source text: <https://github.com/github/docs/blob/main/data/reusables/gated-features/repo-rules.md>
* Protected branches: the same limit. Source text: <https://github.com/github/docs/blob/main/data/reusables/gated-features/protected-branches.md> "Restrict who can push" is available "in public repositories owned by a GitHub Free organization and in all repositories owned by an organization using GitHub Team or GitHub Enterprise Cloud." **[docs]** <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches#restrict-who-can-push-to-matching-branches>
* Draft PRs: "available in public repositories with GitHub Free and GitHub Free for organizations, GitHub Pro, and legacy per-repository billing plans, and in public and private repositories with GitHub Team and GitHub Enterprise Cloud." **[docs]** <https://docs.github.com/en/rest/pulls/pulls#create-a-pull-request>

Thus, if the agent repo becomes private while the organization is on GitHub Free, the design loses the branch rule and the draft PR. A private agent repo needs GitHub Team. **[inferred]**

### Other facts about rules

* A ruleset on `loop/*` can make the App the only writer of the Loop branches: the rules "Restrict creations", "Restrict updates" and "Restrict deletions", with the App as the only bypass actor. Without such a rule, each person with write access can push to `loop/<id>`. **[docs]** for the rules: <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets>
* In a ruleset pattern, `*` does not match `/`. The pattern `loop/*` matches `loop/<id>` only when the ID has no `/`. **[docs]** <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository#using-fnmatch-syntax>
* Rulesets and branch protection rules add up: "all applicable rules are enforced". **[docs]** <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets#about-rulesets-and-protected-branches>
* If a rule on the default branch requires signed commits, unsigned commits on `loop/<id>` can block the merge of the PR by a person. **[docs]** <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets#require-signed-commits> A commit that the App makes with no custom author, committer or signature can get a bot signature that GitHub shows as verified. **[docs]** <https://docs.github.com/en/authentication/managing-commit-signature-verification/about-commit-signature-verification#signature-verification-for-bots> The response of `POST git/commits` has `verification.verified`. **[test]**

## 5. The App cannot mark a draft PR as ready for review

**Verdict: not confirmed by the docs.** The docs show no permission and no rule that removes this. Expect that the App can do it.

* The REST API cannot change the draft state. `PATCH /repos/{owner}/{repo}/pulls/{pull_number}` takes `title`, `body`, `state`, `base` and `maintainer_can_modify`. It has no `draft` parameter. **[docs]** <https://docs.github.com/en/rest/pulls/pulls#update-a-pull-request>
* The GraphQL API can: the mutation `markPullRequestReadyForReview` takes `pullRequestId`. **[docs]** <https://docs.github.com/en/graphql/reference/pulls#markpullrequestreadyforreview>
* An installation access token works with the GraphQL API. The docs name no permission for each mutation: "For GraphQL requests, you should test that your app has the required permissions for the GraphQL queries and mutations that you want to make." **[docs]** <https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app-installation>
* A GitHub App has one permission for pull requests: "Pull requests", with the levels read and write. No level separates "open a draft PR" from "mark a PR as ready". **[docs]** <https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps#repository-permissions-for-pull-requests>
* The App needs "Pull requests" (write) to open the draft PR. Thus the probable answer to the ticket is: "Pull requests" (write) gives this ability, and only the removal of "Pull requests" (write) removes it. Then the App cannot open the PR. **[inferred]** **[test]**
* The list of ruleset rules has no rule about the draft state. **[docs]** <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets>

What this means for ADR 0006 point 11: "cannot mark it ready for review" is a property of the backend code, not of GitHub. The backend has no route that calls the mutation. The control that GitHub enforces is the rule of point 4d: if the App marks the PR as ready, it still cannot merge it. The effect of "ready" that the docs name is that GitHub requests reviews from code owners. **[docs]** <https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/proposing-changes-to-your-work-with-pull-requests/changing-the-stage-of-a-pull-request>

## Rate limits

### Primary limit

* An installation access token uses the limit of the installation: 5,000 REST requests for each hour. An installation on a GitHub Enterprise Cloud organization has 15,000. **[docs]** <https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#primary-rate-limit-for-github-app-installations>
* The limit grows only for an installation with more than 20 repositories, or on an organization with more than 20 users (50 more for each), to a maximum of 12,500. **[docs]** Same page. The pilot stays at 5,000. **[inferred]**
* The limit belongs to the installation. All Loops on the agent repo share it. **[inferred]**
* The GraphQL API has a separate limit: 5,000 points for each hour for an installation. **[docs]** <https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api>
* Each response has the headers `x-ratelimit-limit`, `x-ratelimit-remaining`, `x-ratelimit-used` and `x-ratelimit-reset`. A request over the limit gets 403 or 429. **[docs]** <https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#checking-the-status-of-your-rate-limit>

### Secondary limits

**[docs]** for each line: <https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#about-secondary-rate-limits>

* A maximum of 100 concurrent requests.
* A maximum of 900 points for each minute for one REST endpoint. A `GET` costs 1 point. A `POST`, `PATCH`, `PUT` or `DELETE` costs 5 points. Thus one write endpoint accepts 180 requests for each minute.
* "In general, no more than 80 content-generating requests per minute and no more than 500 content-generating requests per hour are allowed. Some endpoints have lower content creation limits."
* "These secondary rate limits are subject to change without notice." There is no way to read the status of a secondary limit.
* A request over a secondary limit gets 403 or 429. Obey the `retry-after` header if it is there. If not, wait a minimum of one minute, then longer for each retry.

`POST /pulls` and the merge call have this note: "Creating content too quickly using this endpoint may result in secondary rate limiting." The Git database pages have no such note. The docs do not say if a tree, a commit or a ref update is a "content-generating request". **[docs]** <https://docs.github.com/en/rest/pulls/pulls#create-a-pull-request>

GitHub recommends: make requests one after the other, not at the same time, and "wait at least one second between each request" for many write requests. **[docs]** <https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api>

### What one Loop uses

**[inferred]** from the call sequences of points 1 and 2.

* One failed Experiment: 3 writes for the commit, 2 writes for the revert, and 2 or 3 reads. That is 5 writes and approximately 8 requests.
* A Loop with 30 Experiments: approximately 150 writes and 250 requests in total, plus one new token for each hour, one branch and one PR.
* This is 5% of the primary limit of one hour, and a Loop takes much longer than one hour of calls, because each Experiment waits for its Runs.
* If Git database writes count as content, the limit of 500 for each hour is 100 Experiments for each hour for all Loops together. One Loop cannot reach this. Many Loops at the same time can come near it.
* Conclusion: one Loop reaches no documented limit. The backend must still handle 403 and 429 with `retry-after`, because a secondary limit can change and has no status call.

## What a repeated write returns

ADR 0006 point 7 says that each step is safe to do again after a restart. The REST docs describe no idempotency key for these endpoints. Each endpoint lists `422 Validation failed, or the endpoint has been spammed` and gives no error text for a repeat. The general page says that a 422 body has an `errors` list with a `code`, and that `already_exists` means "Another resource has the same value as one of your parameters." **[docs]** <https://docs.github.com/en/rest/using-the-rest-api/troubleshooting-the-rest-api#validation-failed>

| Write | A second, identical call | Mark |
|---|---|---|
| `POST git/trees` (and `POST git/blobs`) | The same SHA again, with 201. A Git object ID is a hash of the content, so the same content gives the same object. Safe to repeat. | **[inferred]** from <https://git-scm.com/book/en/v2/Git-Internals-Git-Objects> **[test]** |
| `POST git/commits` with no dates | A new commit object with a different SHA. The default is "the authenticated user and the current date", and the date is part of the commit. The extra object is on no branch and does no harm. | **[docs]** for the default: <https://docs.github.com/en/rest/git/commits#create-a-commit> **[inferred]** for the result |
| `POST git/commits` with `author` and `committer` set, each with a fixed `date` | The same SHA again. But a commit with custom author or committer data gets no bot signature. | **[inferred]** **[test]** Signature: **[docs]** <https://docs.github.com/en/authentication/managing-commit-signature-verification/about-commit-signature-verification#signature-verification-for-bots> |
| `PATCH git/refs/{ref}` with `force: false`, to the SHA that the ref already has | Expected: 200 and no change. The docs do not describe this case. | **[test]** |
| `PATCH git/refs/{ref}` with `force: false`, when a different writer moved the ref | 422. `force: false` makes "sure the update is a fast-forward update". | **[docs]** <https://docs.github.com/en/rest/git/refs#update-a-reference> The error text: **[test]** |
| `POST git/refs` for a branch that exists | 422. The docs list 422 and 409 and give no text. | **[docs]** for the codes: <https://docs.github.com/en/rest/git/refs#create-a-reference> The code for this case: **[test]** |
| `POST /pulls` for a head and base that already have an open PR | 422. The docs list 201, 403 and 422 and give no text. | **[docs]** for the codes: <https://docs.github.com/en/rest/pulls/pulls#create-a-pull-request> The code for this case: **[test]** |
| `markPullRequestReadyForReview`, merge | Not applicable. The backend does not call them. | |

A design that is safe with only the documented behaviour: read before each write.

* **Branch.** `GET git/ref/heads/loop/<id>`. 404 means that the branch does not exist. Then create it. **[docs]** <https://docs.github.com/en/rest/git/refs#get-a-reference>
* **Commit.** Read the head of `loop/<id>` and its commits with `GET /repos/{owner}/{repo}/commits?sha=loop/<id>`. If a commit has the trailer `Kitaru-Experiment: <id>`, use its SHA and make no new commit. **[docs]** for the `sha` parameter: <https://docs.github.com/en/rest/commits/commits#list-commits> The revert commit needs a mark of its own in the message for the same check. **[inferred]**
* **Ref update.** Always `force: false`, with a commit whose parent is the head that the backend read. Then a second writer causes a 422, not a lost commit. This is the only step that changes the branch. **[inferred]** from <https://docs.github.com/en/rest/git/refs#update-a-reference>
* **PR.** `GET /repos/{owner}/{repo}/pulls?head=evalve-app:loop/<id>&base=main&state=all`. If the list has a PR, use it. **[docs]** <https://docs.github.com/en/rest/pulls/pulls#list-pull-requests>
* **Token.** A second token call makes a second token. This is safe. Keep the token in a cache up to a time before `expires_at`. **[docs]** <https://docs.github.com/en/apps/creating-github-apps/about-creating-github-apps/best-practices-for-creating-a-github-app>

## The minimal set of App permissions

| Permission | Level | Why |
|---|---|---|
| Contents (repository) | Read and write | Points 1 and 2: trees, commits, refs. Reads of refs, commits and the commit list. |
| Pull requests (repository) | Read and write | Point 4b: open the draft PR. List the PRs for the repeat check. |
| Metadata (repository) | Read | Basic repo data, and the read of rulesets (`GET /repos/{owner}/{repo}/rulesets`). **[docs]** <https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps#repository-permissions-for-metadata> |

* This agrees with sc-255: Contents (read and write) and Pull requests (read and write).
* Do not add: Administration (it bypasses branch protection), Workflows (only for files in `.github/workflows`), and each organization permission.
* The App needs no webhook and no user authorization for these calls. **[inferred]**
* No permission in this set can be removed to stop a merge (point 4d) or to stop "ready for review" (point 5).

## Where the findings differ from ADR 0006 and sc-255

1. **ADR 0006, considered options: "the commit is one call to the Git Data API".** It is three write calls: tree, commit, ref update. Only the last call changes the branch. A commit in one call exists only in the GraphQL API (`createCommitOnBranch`).
2. **ADR 0006 point 11: "The GitHub App cannot merge the PR".** True only with a rule that restricts who can update the default branch. The permission "Contents" (write), which the App must have, permits the merge call.
3. **ADR 0006 point 11: "and cannot mark it ready for review".** GitHub has no permission and no rule for this. It is true only because the backend has no code that does it.
4. **sc-255: "Branch protection on the default branch".** The story must name the setting: "Restrict who can push to matching branches" without the App, or the ruleset rule "Restrict updates" without the App on the bypass list. "Require a pull request" alone stops the push, but not the merge after a person approves.
5. **The plan.** Neither text says that the rule and the draft PR depend on a public repo while the organization is on GitHub Free.
6. **ADR 0006 point 7: "Each step is safe to do again".** For the commit, this needs a read first (find the commit by its trailer). A repeated `POST git/commits` makes a second commit object.
7. **sc-255: "A token lasts 1 hour", "limited to the one repo".** Both are correct. Add: the token has no fixed length.

## Needs a test on the real repo

A test needs the App of sc-255, a test branch and a test PR. Each line is a claim that the docs do not confirm.

1. **Merge is refused (point 4d).** With the rule in place and one approval from a person, `PUT /pulls/{n}/merge` with the token of the App fails. Record the status code and the message.
2. **Push to the default branch is refused (point 4c).** `PATCH git/refs/heads/main` with the token of the App fails. Record the status code and the message. This is part of the first acceptance criterion of sc-255.
3. **Ready for review (point 5).** The GraphQL mutation `markPullRequestReadyForReview` with the token of the App, on a draft PR that the App opened. Expected: it succeeds.
4. **The App opens a draft PR (point 4b)** on the organization repo, with `draft: true`.
5. **A repeated ref update** to the same SHA with `force: false` returns 200.
6. **A repeated branch creation** (`POST git/refs`) returns 422. Record the `errors` code and the message.
7. **A repeated PR creation** (`POST /pulls`) returns 422. Record the `errors` code and the message.
8. **A repeated tree call** returns the same SHA. A repeated commit call with fixed `author` and `committer` dates returns the same SHA.
9. **A ref update that is not a fast-forward** with `force: false` returns 422. Record the message.
10. **The signature of a commit of the App.** Read `verification.verified` in the response of `POST git/commits` with no `author` and no `committer`.
11. **The file mode.** A tree entry with `content` and mode `100644` for a path that the base tree already has. Confirm that only the content changes.
12. **The rate limit headers.** Read `x-ratelimit-limit` on a response to confirm 5,000 for the installation.
