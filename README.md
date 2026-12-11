# Evalve

Evalve deploys one shared Kitaru server to AWS. The operator uses the Evalve CLI. Teammates sign in through a browser invitation and connect their agents with an API key from the Bundled dashboard or the Evalve dashboard.

- [Teammate quickstart](docs/team-quickstart.md)
- [AWS pilot runbook and cost estimate](docs/aws-pilot.md)

## Operator setup

Install Python 3.11.4+, uv, and AWS CLI v2 on your workstation.

### Install Terraform

Evalve requires Terraform 1.11 or newer in the 1.x series. On macOS, use Homebrew to install it.

```sh
brew tap hashicorp/tap
brew install hashicorp/tap/terraform
```

For other installation methods, follow HashiCorp's instructions for your platform and make sure `terraform` is on your `PATH`. [HashiCorp Terraform installation guide](https://developer.hashicorp.com/terraform/install)

Run `terraform version` to confirm the command works and reports a supported version.

### Install Evalve and sign in to AWS

From the root of your repository checkout, install the Evalve CLI and set up its AWS profile.

```sh
uv tool install .
aws login --profile evalve
evalve up --help
```

If the AWS profile has no region configured, pass `--region` to `up`. The CLI checks the target account before and after confirmation and asks the AWS CLI to refresh credentials during Terraform operations. [AWS console sign-in for local development](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.html)

## Pilot provisioning

Review the monthly cost for the selected region and instance sizes before the pilot. Include Linux EC2, 20 GiB of gp3 EBS, one Elastic IP, single-AZ RDS PostgreSQL with 20 GiB of gp3, backups, Secrets Manager, S3, and expected data transfer. Check Free Tier coverage in the account's billing console. [AWS Pricing Calculator](https://calculator.aws/)

```sh
evalve up --server-type t3.small --database-class db.t4g.micro --backup-retention-days 1
```

The sizes above are examples. Use one day of automated RDS backup retention for the Free plan pilot. A new team deployment defaults to seven days. `up` prompts for your estimate in USD before credits and shows the account, region, resources, and estimate for confirmation. It sets up the private, versioned S3 state bucket on the first run. When HTTPS is ready, `up` prints the Bundled dashboard URL and the Evalve dashboard URL.

Run `evalve credentials` with the same AWS profile and region to print the `default` username and bootstrap password in your terminal. If you changed the password in Kitaru, use your current password.

Use the same command and options to retry an interrupted provisioning attempt, adjusting any settings AWS rejected. After a successful apply, `up` reads the deployed sizes, hostname, and backup retention from S3 state. Run lifecycle operations from one operator machine at a time. Terraform uses S3 locking, and Evalve also takes a local operation lock.

If Terraform fails to save state to S3, Evalve prints the path of its local recovery file and blocks the next operation on that machine. Reconcile the recovery file with the S3 backend before retrying.

To switch to a custom domain, point the A records of `<hostname>` and `dashboard.<hostname>` at the deployment's Elastic IP, wait for DNS to resolve, then run `evalve up --domain <hostname>`. `up` checks both names before it changes AWS. Changing the hostname replaces EC2, so expect a short outage. The Elastic IP and RDS database are retained.

## Evalve dashboard

`up` installs the Evalve dashboard at `https://dashboard.<hostname>` (ADR 0007). The Bundled dashboard keeps `https://<hostname>`. The bundle is an `evalve-ui` release, pinned by URL and SHA-256 in `DEFAULT_DASHBOARD_URL` and `DEFAULT_DASHBOARD_SHA256` in `src/evalve/cli.py`, so you pass no option.

Through Systems Manager, the server downloads the bundle from GitHub, checks the SHA-256, unpacks it into its own release folder, and switches the served `current` link to it. A bad download leaves the served dashboard as it was. A release that is already unpacked is not downloaded again. `up` and `start` then wait until the dashboard answers with the Evalve page, and fail if it doesn't.

The first `up` after an upgrade to this version replaces EC2 once, because the server setup changed. The URL and the RDS data stay. With a custom domain, add the `dashboard.<domain>` DNS record before that `up`.

## Evalve backend

The Evalve backend holds Loop state (ADR 0004). `up` deploys it by default. The image is pinned by digest in `DEFAULT_BACKEND_IMAGE` in `src/evalve/cli.py`, so you don't pass a digest.

To test another image, pin it:
```sh
evalve up --backend-image ghcr.io/evalve-app/evalve-backend@sha256:<digest>
```

To build the image of a branch and test it with no release, see [Test unreleased changes on the deployment](#test-unreleased-changes-on-the-deployment).

`up` saves the image and whether you pinned it in S3 state. A pinned image stays until you run `evalve up --backend-image default`. Pass `--backend-image ""` to remove the backend. A plain `up` never turns on a backend that is off.

Caddy sends `https://<hostname>/evalve/*` to the backend. `start` waits until `/evalve/health` reports a working database and the pinned image. `up` checks it after it installs the dashboard. If the backend doesn't come up, `up` ends with an error that points to `journalctl -u evalve-backend`, and Kitaru and the dashboard keep running. Fix the cause and run `up` again. A new image restarts only the backend container. Turning the backend on or off replaces EC2, and `up` installs the dashboard on the new server. The dashboard address also sends `/evalve/*` to the backend, so the dashboard can call it.

The backend logs in as its own role, `evalve`, which can't reach Kitaru's database (ADR 0005). Before each start, the server runs `setup-database` with the master login to create the role and set its password from the secret `evalve/backend`. `journalctl -u evalve-backend` on the server shows what it did.

The first `up` after this version replaces EC2 once on every deployment, including those without a backend. Expect a brief outage. The URL and the RDS data stay.

For deployments with a backend, `evalve up` writes the Fargate settings to `/etc/evalve/backend-settings.env` over Systems Manager. The first `up` with the new backend unit replaces the EC2 instance once because the unit is defined in instance user data. Later settings changes restart only the backend.

## Loop tasks and agent images

A deployment with a backend also gets what a Loop task needs (ADR 0006 point 13, and `GLOSSARY.md` for the term). A deployment with no backend gets none of this.

A Loop task runs a cohort version of at most 1,000 sessions. The Supervisor in the Loop task accepts a reply of the backend with at most 1,000 Assignments, one for each Replay of the Run, and at most 1,000 different job IDs and 1,000 different worker tokens for one Run. A reply can have at most 1 MiB, each field of an Assignment at most 4,096 characters, and a job ID at most 255 bytes. These limits are not the number of Replays that run at the same time. The backend does not check the size of the cohort. With a larger cohort, each poll of the Supervisor fails with `poll_failed` in its log, from the first reply that is over a limit. A Replay that started before that reply continues, no other Replay starts, and the Run does not complete.

`up` makes the ECR repository `evalve-agent-images` before Terraform runs. The repository is private, has immutable tags and has no lifecycle policy. If it exists, `up` uses it and does not change it or its images. The AWS profile of the Operator needs `ecr:DescribeRepositories` and `ecr:CreateRepository`.

The repository stays after `evalve down` and after `evalve up --backend-image ""`. No Evalve command deletes the repository or an image, because a restore needs the agent images: a new build of the same commit gives a different digest. To remove the repository, delete it by hand in ECR.

Terraform adds a security group for Loop tasks and a push-only role for the repository. The security group has no ingress. Its egress is TCP 443, plus the ports that you set:

```sh
evalve up --loop-task-port 5432      # repeat the flag for more ports
evalve up --no-loop-task-ports       # back to TCP 443 only
```

The flags replace the saved list. A plain `up` keeps the list, and `down` and `up --restore` keep it too. Only the instance role can assume the push-only role, which can push an image and cannot delete one.

Terraform also adds one policy to the instance role, for the work of the backend. With it the backend runs, stops, describes and tags Loop tasks of the cluster `evalve`, registers task definitions of the families `evalve-loop-task-*`, passes the execution role to ECS tasks, assumes the push-only role, and checks that an image is in the repository. The policy refuses a task with ECS Exec on. The role cannot list tasks.

## Build, push and register an agent image

Teammates and the Operator use `evalve build` from a clean clone of the agent
repository. It requires Python 3.11.4+, Git, and Docker with a running daemon, or
Podman when Docker is absent from `PATH`. It needs no AWS profile, AWS CLI or
Terraform, only a Kitaru API key. Docker being installed but unavailable is an
error; the command does not switch engines in that case.

The command builds the agent image of the current commit, checks it, pushes it
to the agent image repository of the Deployment, and registers one new Kitaru
agent version for it. The example is the pilot agent:

```sh
export KITARU_API_URL=https://kitaru.example.com
export KITARU_API_KEY=<your Kitaru API key>
evalve build --agent studybot \
  --command '/app/.venv/bin/python -m app.kitaru_entry' \
  --timeout-seconds 300 \
  --tool search_lessons --tool get_code_example --tool get_mock_progress \
  --secret OPENAI_API_KEY --secret DATABASE_URL \
  --env OPENAI_MODEL=gpt-4o-mini
```

`KITARU_API_URL` and `KITARU_API_KEY` come from the environment, or from a
file of `NAME=value` lines that `--env-file` names. The environment wins. No
flag takes the key. Each request needs HTTPS and times out after 15 seconds.
Plain HTTP is allowed only for exact `localhost` or a literal loopback IP,
such as `127.0.0.1` or `::1`; other hosts, including private-network
addresses, must use HTTPS.

Before the build, the command checks what needs no image, so that a mistake
does not cost a build:

- The agent of `--agent` must exist in Kitaru. Register it with Onboarding or
  with `kitaru agent register`.
- Each `--secret NAME` names a Kitaru secret, which holds a value that the
  agent needs in a Run, such as a model key. A name has letters, digits, `_`
  and `-`, with a letter or a digit first and last.
  - If Kitaru has the secret, the command attaches it as it is. A value of that
    name in your environment is ignored. Opting in to model discovery makes a
    separate read after registration.
  - If Kitaru does not have it, the command needs the value one time, to make
    the secret. It takes the value from the environment variable `NAME`. With
    no such variable, it asks for the value with a hidden prompt. With no
    variable and no terminal, it stops. It does not read a secret value from
    `--env-file`.

After the checks of the image, the command does these steps:

1. It asks the Evalve backend for a temporary password for the agent image
   repository. The password can push to that one repository and can do
   nothing else.
2. It gives the password to the engine (`docker login`, on standard input),
   pushes the image, and makes the engine forget the password
   (`docker logout`).
3. It makes each Kitaru secret that did not exist.
4. It registers the agent version. The run spec holds `--command`,
   `--working-dir`, each `--env` value, the secrets, and three values that the
   backend reads: `EVALVE_AGENT_IMAGE_DIGEST`, `EVALVE_COMMIT` and
   `EVALVE_SUPERVISOR_CONTRACT_VERSION`.

The output names the agent, the ID and the number of the new agent version,
the image tag, the image digest, and "found" or "made" for each secret. Each
build registers one new agent version and changes no agent version that
exists. The command never prints the key, the password or a secret value.

Know these effects and limits:

- **The engine forgets its password for the repository.** If you logged the
  engine in to the agent image repository yourself, run your login command
  again after the build. Nothing changes in AWS.
- **Run one build at a time on one computer.** The build that ends first makes
  the engine forget the password, and the push of the other build can then
  fail.
- **A stop after the push leaves an image with no agent version.** The command
  then prints "The image `<tag>` is in the repository, but no agent version
  was registered. Run the command again. It makes a new image.", the reason,
  and the Kitaru secrets that the run made. A second run attaches those
  secrets as they are. Nobody deletes an image through Evalve.
- **A secret name is for the full Kitaru server,** and each Kitaru account can
  read each secret.
- **The local image is removed after a push,** also after a failed push, so
  that builds do not fill the disk. The Kitaru worker image and the build
  cache of the engine stay. `--keep-image` keeps the image as
  `evalve-agent-image:<tag>`. This is the only way to get the pushed image on
  your computer, because the temporary password cannot pull.

### Build and check only

```sh
export KITARU_API_URL=https://kitaru.example.com
evalve build --agent my-agent \
  --command 'uv run --no-sync python -m app.kitaru_entry' \
  --no-push
```

With `--no-push`, the command builds and checks the image, and stops. It
prints a local image name such as
`evalve-agent-image:abc123def456-20261127153000-<32 hex UUID>` and
"Nothing was pushed and nothing was registered." It needs no Kitaru API key,
sends no credential and does not look up the agent or the secrets. It still
needs the server's public `/api/v1/info` endpoint and pulls its matching
worker base image. `--keep-image` changes nothing here: `--no-push` always
keeps its image.

### The build context and the Dockerfile

The context is `git archive` of the current commit, from the repository root.
Commit or remove pending changes first; ignored, untracked files such as a
local `.env` are excluded. Submodules and Git LFS files are currently refused.
Safe archive extraction also refuses committed symlinks with absolute targets
or targets outside the archived repository; use relative links within it.
The Dockerfile is trusted project code and may download dependencies: this
certifies the committed context and the worker checks, not reproducibility.

The team's Dockerfile must:

- Start from `zenmldocker/kitaru-worker:<server version>`. The base layers must
  remain in order. Builds target `linux/amd64`, including on ARM machines.
- Install `kitaru[cli]` at that exact version in `/app/.venv`. Both the package
  version and `kitaru worker start --help` must work. If the commit has a
  `uv.lock`, every `kitaru` entry must match the server version too.
- Give `/app`, its contents, the working directory and its parents to root,
  without write access for uid 1000. For example, use `USER root`, copy source
  with `COPY --chown=root:root . /app`, install dependencies, then
  `RUN chown -R root:root /app && chmod -R go-w /app`.
- Keep `.env` files out of the source and keep `/usr/bin/timeout` and
  `/usr/local/bin/python3` executable. The working directory must exist.

Evalve adds the Supervisor from the installed CLI as the final layer, locks
`/tmp`, `/var/tmp`, `/run/lock`, `/home/kitaru` and their contents, and creates
`/tmp/evalve` owned by uid 1000 with mode 0700. Only `/tmp/evalve` in the image
may be writable by the worker user. Other writable image locations are a
refusal: correct their ownership and modes in the team's Dockerfile. The
engine creates `/dev/shm` and `/dev/mqueue` at runtime; the Supervisor clears
them between Runs. The final layer does not fix writable source files.

The final layer also compiles Python bytecode, as root, with
`/app/.venv/bin/python` and `compileall` over `/app`, `/app/.venv`, the
working directory and the symlinked directories in them. The worker user
cannot write bytecode into the read-only source, so without this step Python
compiles each module again at every start. Each bytecode file takes the group
of its source, so the worker user can read it when it can read the source. A
file that does not compile does not stop the build: Python compiles it at
runtime, as before.

Each check runs as uid 1000 with networking disabled and a 60-second timeout.
Unexpected failures refuse the image. The image build itself remains
cancellable and has no fixed timeout. The base-image pull and both image builds
stream engine output live, including anything the Dockerfile prints. Check-container output stays
captured. Source-tree checks use `find` without following symlinks.
They require root ownership of the source files, directories and parents,
including files whose current mode is read-only: a file owner can restore
write access with `chmod`.
Source symlinks get a separate check of their full target chains, reachable
source directories and parent ownership. Mutable targets and broken or cyclic
links are refused with the source path in the error. The final image scan also
refuses any uid-1000-owned path outside `/tmp/evalve`, even if its current mode
is read-only; runtime paths under `/proc`, `/sys` and `/dev` remain excluded.
Source paths and link chains cannot use `/tmp/evalve` or its contents, even
when protected in the team image: the final layer gives that directory to the
worker. Keep the working directory and source targets outside that private area.
Evalve removes its temporary files,
check containers and intermediate image references on success, failure or
interruption, while retaining the pulled base and normal engine cache. The
named local image stays with `--no-push` and with `--keep-image`. After a
login to the agent image repository, the cleanup also makes the engine forget
the password. Cleanup failures produce a nonzero exit and identify
resources needing removal, including the final image name if one was kept and
the logout command to run if the logout failed.
On SIGTERM, SIGHUP or SIGINT, the CLI stops its active child process group and
runs the same cleanup. Signals arriving during cleanup are deferred until all
engine and directory removals finish; further signals do not abort cleanup.
The first interruption determines the exit code (`128 + signal number`), even
if cleanup also fails. Errors name retained resources and any validated image.
Inherited ignored signals stay ignored. SIGKILL and machine failure cannot run cleanup.
The full invocation UUID in each final tag keeps concurrent builds of the
same commit in the same second from replacing each other's names.

Options:

| Flag | Meaning |
| --- | --- |
| `--dockerfile PATH` | Path within the commit, from its root; default `Dockerfile`. |
| `--working-dir DIR` | Absolute directory in the image; default `/app`. |
| `--env-file PATH` | `NAME=value` lines, read only for `KITARU_API_URL` and `KITARU_API_KEY`. Environment variables win, including empty ones. No shell expansion or quoting is performed. |
| `--no-push` | Build and check only. Keep the image locally, push and register nothing. |
| `--keep-image` | Keep the local image after a push. |
| `--timeout-seconds N` | Positive integer for `timeout_seconds` of the run spec, not for the build or the checks. With no flag, Kitaru uses its default. |
| `--tool TOOL` | Capability of the agent version; repeatable, duplicates removed in order. |
| `--secret NAME` | Kitaru secret to attach; repeatable, duplicates removed in order. |
| `--discover-openai-models SECRET` | Declare and discover compatible models for an attached OpenAI replay secret. Requires registration. |
| `--env NAME=value` | Plain value in the `env` of the run spec, which each Kitaru account can read; repeatable. Empty values are allowed; duplicate names and names also used as secrets are refused. |

Both environment and secret names must avoid the reserved prefixes `EVALVE_`
and `KITARU_`. With `--no-push`, the run-spec options are validated but not
used. A command starting `uv run` must include `--no-sync`
among uv's options; an explicit environment Python such as
`/app/.venv/bin/python -m app.kitaru_entry` is also accepted. This catches a
known sync mistake; it does not prove an arbitrary command cannot sync.

To start the final image locally, export `EVALVE_BACKEND_URL`, `EVALVE_LOOP_ID`,
`EVALVE_LOOP_TASK_SECRET` and `KITARU_API_URL`. Use a real Loop ID and the secret
issued for its Loop task. Substitute the local image name that `--no-push` or
`--keep-image` printed. The four
numeric settings are example positive values:

```sh
docker run --rm --init --platform linux/amd64 \
  -e EVALVE_BACKEND_URL -e EVALVE_LOOP_ID \
  -e EVALVE_LOOP_TASK_SECRET -e KITARU_API_URL \
  -e EVALVE_MAX_REPLAYS=1 -e EVALVE_POLL_INTERVAL_SECONDS=2 \
  -e EVALVE_IDLE_TIMEOUT_SECONDS=300 -e EVALVE_SOFT_LIFETIME_SECONDS=3600 \
  evalve-agent-image:<printed-tag>
```

Both URLs must be reachable from the container and use HTTPS. HTTP is accepted
only when its hostname is exactly `localhost` or a literal loopback IP. For a
backend on the builder's laptop, use a container-reachable HTTPS endpoint or a
network mode that makes the backend reachable on the container's loopback.
`http://host.docker.internal` is refused. The Supervisor's entrypoint is already
in the image. On an Apple
Silicon Mac, Docker Desktop's x86 emulator (Rosetta) may exit with code 133
when a container program reads `/proc/<pid>/cmdline`: Rosetta tries to write
under the locked `/tmp`. Fargate Loop tasks have no emulator.

Podman gives the same base layers as Docker and the same results for the
checks, also rootless (compared on x86_64 Linux with Podman 5.8.9 and
Docker 29.10.1). Two points come from Podman:

- With both engines, the command pulls the base image by its full name,
  `docker.io/zenmldocker/kitaru-worker:<server version>`. With
  `short-name-mode = "enforcing"` (the Fedora default), Podman refuses a short
  name in a pull with no terminal. The `FROM` line of the team can keep the
  short name: the build finds the pulled image.
- One command is different for Podman: the push writes the digest to a file
  in the temporary directory (`push --digestfile`). Podman shows the digest of
  its local manifest in `RepoDigests`, and its push compresses the layers, so
  the registry has a different digest. Docker has no `--digestfile`, and its
  `RepoDigests` has the digest of the registry. A `docker` that is Podman
  (Fedora's `podman-docker`) also gets `--digestfile`: the command reads the
  first line of `docker --version`.

Podman names a local image `localhost/evalve-agent-image:<tag>`. Its image ID
has no `sha256:` prefix. The registered digest has the form
`sha256:<64 hex>` with both engines.

When a cached multi-platform tag inspects as ARM despite an AMD64 pull,
Evalve requests `image inspect --platform linux/amd64`. An engine that cannot
resolve the AMD64 image is refused; update the engine or remove the conflicting
cached platform. Evalve never compares base layers from different architectures.

### Discover and refresh OpenAI models

Opt in on a build by adding `--discover-openai-models SECRET` alongside the
matching `--secret SECRET`. For example, StudyBot can use
`--secret OPENAI_API_KEY --discover-openai-models OPENAI_API_KEY`. The pilot
assumes that the agent uses first-party OpenAI Chat Completions with text
output and function calling. An existing selected secret must provide
`OPENAI_API_KEY`. If the builder creates the selected secret, it reads from
the local variable named `SECRET` or the hidden prompt and stores the value
under `OPENAI_API_KEY` in Kitaru.

The declaration lives in the registered run spec and contains the binding
UUID and the replay profile. After registration, the CLI rereads that version
and its attached secrets, then connects directly to `api.openai.com` over
HTTPS to list models. This request bypasses proxies configured in the CLI
environment. A restricted key, unavailable endpoint, or ambiguous binding
leaves registration successful and reports discovery as unavailable.

The pilot accepts these exact IDs when the replay key can list them.

- `gpt-5.4`
- `gpt-5.4-2026-03-05`
- `gpt-5.4-mini`
- `gpt-5.4-mini-2026-03-17`

StudyBot's configured `gpt-4o-mini` is outside the candidate set because OpenAI
has announced its January 14, 2027 shutdown. The registered run spec supplies
the baseline model. A successful listing with no compatible IDs produces an
empty catalog. [OpenAI deprecations](https://developers.openai.com/api/docs/deprecations)

The agent version owner can repeat discovery with their normal Kitaru API key:

```bash
evalve models refresh --agent-version UUID
```

Use the UUID that `evalve build` prints. Refresh reads the registered
declaration and works without a new Agent image. If cleanup fails after
registration, the build error prints the refresh command for that version.
Versions registered without a declaration are ineligible for refresh. Publishing
requires an Evalve backend with the model catalog API. A newer published
result, including `unavailable`, replaces the previous catalog. Exit status
zero means the backend accepted the result. Check the output for `ready`, `empty`, or
`unavailable` before starting a Loop with model changes. The command exits
nonzero if it cannot publish a result.

## Loops on Fargate: rules and limits

Know these rules and limits before a Loop runs on AWS. The design and the
security limits that the pilot accepts are in
[ADR 0006](docs/adr/0006-an-experiment-of-a-loop-is-a-commit-and-an-agent-version.md),
point 13 and its Consequences.

### For a Teammate

- **State outside the Loop task is not isolated.** A Replay sees nothing that
  a different Replay wrote inside the Loop task, with the limit of `/dev/shm`
  and `/dev/mqueue` below. This isolation is for correctness, not security:
  code that acts on purpose can get past it in two more ways, which the
  Consequences of
  [ADR 0006](docs/adr/0006-an-experiment-of-a-loop-is-a-commit-and-an-agent-version.md)
  list. The database of the agent and the tool results on the Kitaru server
  are outside the Loop task. A write to an imported session between two Runs
  changes what the next Run reads.
- **An agent writes only below its home directory and its temporary
  directory.** In a Loop task, code of a Replay (the agent, each process that
  it starts, and the evaluators) can write only below `HOME` and `TMPDIR`. A
  write to a fixed path (for example `/tmp/cache.json`) gives a permission
  error, and the Replay fails. A relative path of the agent fails too, because
  the agent runs in its working directory (`/app` by default), which cannot be
  written. The Control Experiment shows this at its first Run. No setting
  opens a different place: correct the agent.
- **`/dev/shm` and `/dev/mqueue` are shared in one Run.** Replays of the same
  Run can see the files of each other in these two places. The Supervisor
  empties them before each Run.
- **A Loop passes on the mean pass^k of the cohort** (ADR 0010, from backend
  0.6.0). The target is fixed when the Loop starts. With no target, it is
  100% (`1.0`). Each Experiment gets `n` Runs. After the Control Experiment,
  the Loop ends as `already_passing` when its mean reaches the target, or
  asks the coding agent for the first change at once: it waits for no
  person. An Experiment that reaches the target gets `n` new confirmation
  Runs, and it passes only when the mean of those Runs alone also reaches
  the target.
- **Only the coding agent of the Loop owner drives a Loop.** An open Evalve
  dashboard page refreshes a Loop and can cancel it. It starts no Run.
- **A laptop worker can make a Run incomplete.** While a Loop runs, start a
  worker only with `kitaru worker start --claim importer --claim analyzer`. A
  worker with an `agent` claim, an `evaluator` claim or no `--claim` can take
  the work of a Loop, and that Run is then `incomplete`.
- **A `model` override needs the key of its provider.** It must name a model
  of a provider whose key is attached to the agent version. Nothing checks
  this.
- **An evaluator declares its dependencies inline,** in a script metadata
  block (`# /// script`, PEP 723). The Loop task installs nothing else for it.
- **A judge gets its key only from a provider connection.** A judge that is
  registered with no connection schema passes the preflight and runs with no
  key. The preflight does not check that a connection holds a valid key, or
  that a given connection is for the provider of the judge. It runs only when
  a Loop starts: a connection that is deleted later gives a judge with no key.
- **One judge key serves the team.** One default connection for a provider
  gives its key to the Loops of each Teammate, unless a Loop names a
  connection.
- **A secret name has one value.** Two agents cannot have different values
  for one secret name, because the name is for the full Kitaru server. See
  [Build, push and register an agent image](#build-push-and-register-an-agent-image).
- **The build on an ARM machine is slow.** It uses emulation, because each
  agent image is for `linux/amd64`. See
  [The build context and the Dockerfile](#the-build-context-and-the-dockerfile).

### For the Operator

- **A port other than 443 needs a flag.** With no saved ports, a Loop task has
  egress only on TCP 443. An agent that needs a different port needs
  `evalve up --loop-task-port <port>`. See
  [Loop tasks and agent images](#loop-tasks-and-agent-images).
- **A changed deployment setting waits for the next Loop task.** It reaches a
  running Loop at its next replacement Loop task, not before. The ports of
  `--loop-task-port` are the exception: they are rules of the security group,
  so they apply at once, also to a Loop task that runs.
- **The AWS profile of the Operator needs permissions that no Terraform
  gives.** `evalve stop` and `evalve down` need `ecs:ListTasks`,
  `ecs:StopTask` and `ecs:DescribeTasks`. `evalve up` and `evalve down` need
  `ecr:DescribeRepositories`, and `evalve up` also needs
  `ecr:CreateRepository`. See
  [Loop tasks and agent images](#loop-tasks-and-agent-images).
- **A restore checks no agent image.** If the Operator deleted an agent image
  or the repository by hand, a new Loop gets the preflight text "Build the
  agent image again.", and a Loop that was `running` in the snapshot ends as
  `failed` after three failed starts. See
  [Stop, start, and recover](#stop-start-and-recover).
- **Backend 0.6.0 needs a new deployment.** It does not carry over a Loop
  of the earlier rules. A deployment from before 0.6.0 is taken down and
  created again. A plain `evalve up` on it is not sufficient. See
  [The upgrade to backend 0.6.0](#the-upgrade-to-backend-060).
- **Upgrade the Kitaru server only when no Loop runs.** Then build each agent
  image again, because an agent image holds the Kitaru worker at the version
  of the server.

## Upgrade the backend or the dashboard

Both are pinned in `src/evalve/cli.py`, so an upgrade is a pull request:

1. Tag a release: `v*` in `evalve-backend`, whose workflow summary prints the image digest, or `v*` in `evalve-ui`, whose Release workflow summary prints the bundle URL and SHA-256.
2. In a pull request, set `DEFAULT_BACKEND_IMAGE`, or `DEFAULT_DASHBOARD_URL` and `DEFAULT_DASHBOARD_SHA256`, to the printed values.
3. After it merges, one Operator runs `git pull`, `uv tool install --force .`, and `evalve up`. Teammates need nothing, because the shared server is updated.

`uv tool install` copies the code, so the pins update only when you reinstall. Every Operator reinstalls after each pull, because an older install that runs `up` puts the older version back.

### Verify a release with Judge metering

Before tagging the release, use the stock Kitaru server and worker paired by the deployment.
Run a small Loop with a test Judge that reports known provider token counts. The Supervisor
passes `EVALVE_BACKEND_URL` to the worker, and Kitaru supplies the evaluator's task credential.
Any evaluator that implements the reporting contract can run this check.

1. Return a Kitaru verdict after submitting a complete usage report. Confirm that Evalve
   collects that verdict and that the Run's `judge_recorded_usd` matches the known cost.
2. Have the same task attempt resend the identical report before returning its verdict.
   Confirm both requests succeed and Evalve charges the report once.
3. Run the same Judge without reporting usage. Check that the verdict still appears and that
   the Run uses `judge_estimate_usd`. The next-Run forecast uses the largest applicable estimate
   or collected Run cost.

Once the published backend digest and dashboard bundle URL and SHA-256 are available,
pin them in `src/evalve/cli.py` and follow the upgrade steps above. On the upgraded stack, run
a fresh Loop and check that the dashboard shows the backend-selected Run, the chosen Base
on a proposed Experiment, and the recorded and estimated Judge spend.

### The upgrade to backend 0.6.0

Backend 0.6.0 has the Loop rules of ADR 0010. It does not convert a Loop of the earlier rules. A plain `evalve up` on a deployment from before 0.6.0 keeps the RDS database. Then the backend stops before it serves requests: its migration 6 refuses a stored Loop with the outcome `max_runs`, or with `completed` and `stopped_idle`. Kitaru continues to run, and `up` ends with an error that points to `journalctl -u evalve-backend`.

On a deployment from before 0.6.0, do these steps. With no deployment, do step 4 only, with the size flags of [Pilot provisioning](#pilot-provisioning).

1. Make sure that no Loop runs. Tell the Teammates. The new deployment has a new database, so these data are lost: the Loops, and the Kitaru data (agents, cohorts, sessions, evaluators, accounts and API keys). The agent images stay in ECR.
2. Write down the settings of the deployment. Run `evalve up` with the old install, before `git pull`. It shows the EC2 type, the RDS class, the backup retention, the endpoint and the Loop task egress ports. It asks for the monthly estimate first: any value is fine. At "Apply Evalve", answer `N`. Nothing changes.
3. Take the deployment down. `down` takes a snapshot, which stays in AWS. Do not restore it into the new deployment.

   ```sh
   evalve down
   ```

4. Install the new pins and create the deployment again. After `down`, `up` has no saved settings, so give each size again. Without `--backup-retention-days`, the retention is 7 days. Add `--loop-task-port <port>` for each saved port other than 443.

   ```sh
   git pull && uv tool install --force .
   evalve up --server-type <type> --database-class <class> --backup-retention-days <days>
   ```

5. The new deployment has a new `sslip.io` URL and a new Elastic IP. To use the custom domain again, point its DNS records at the new Elastic IP, then run `evalve up --domain <hostname>` (see [Pilot provisioning](#pilot-provisioning)).
6. Run `evalve credentials` for the new `default` password. Invite the Teammates again. Each Teammate makes a new API key, runs `evalve build` again for each agent, because Kitaru lost the agent versions (see [Build, push and register an agent image](#build-push-and-register-an-agent-image)), and imports the sessions of the cohorts again.

## Stop, start, and recover

```sh
evalve stop
evalve start
```

`stop` stops the Evalve backend, drains the Fargate Loop tasks, then stops Kitaru and EC2. It waits up to 150 seconds for ECS to confirm that the Loop tasks have stopped and warns about any tasks still active at the deadline. RDS stays running and the Elastic IP stays associated. `start` brings the same instance back and checks the existing HTTPS endpoint, the Evalve dashboard and, if the deployment has one, the Evalve backend.

```sh
evalve down
evalve up --restore <snapshot-id>
```

`down` asks you to type `evalve` before making changes. It uses the same shutdown sequence as `stop`, then takes an encrypted manual RDS snapshot, verifies the snapshot and its application secret version, and saves the restore metadata to S3 before deleting the runtime infrastructure. It prints the snapshot ID and restore command. The snapshot, its application secret, and the S3 state bucket remain in AWS.

The agent image repository, its images, and ECS task definitions also remain after `down`. The images continue to incur storage charges. Only the Operator deletes the repository, images, or task definitions using an AWS login. A restore needs the original images. A Loop restored from a snapshot fails if its image has been deleted.

If teardown is interrupted, rerun `down` to use the same snapshot. If restoration is interrupted, rerun `up --restore` with the same snapshot ID and options. While either operation is pending, Evalve blocks other lifecycle commands. Restore starts at a new `sslip.io` URL with the dashboard at `dashboard.<new hostname>`, and reuses the saved Kitaru credentials. Update your agents' URLs after restoring, or point your custom domain at the new Elastic IP and switch it again.

## Test unreleased changes on the deployment

An Operator can test a change on the deployment before a release. Each part of Evalve has its own way:

| Part | How to test a branch | What changes on the deployment |
|---|---|---|
| Evalve backend | Build an image of the branch and pin it | The backend container, for each Teammate |
| CLI and Terraform | Run `up` from the checkout | What the branch changes |
| Evalve dashboard | Run the dev server of `evalve-ui` against the deployment | Nothing is installed. Each write in the page changes its data |
| Evalve MCP | Install it from a commit | Nothing is installed. Each tool call acts on it |

The deployment is shared. A backend of a branch serves each Teammate until you return to the release, and it runs with the instance role of the server (ADR 0005). Test with no Loop running, and tell the Teammates.

### An image of a backend branch

Push the branch of `evalve-backend` and wait for its Check workflow. The run uses the `.github/workflows/publish.yml` of the branch, not of `main`. If that file does not contain `dev-`, the branch is too old: rebase it on `main` first. Without that, the workflow uses the name of the branch as the tag, and a name with a `/` fails the build.

Then run the Publish image workflow on the branch, in the checkout of `evalve-backend`:

```sh
RUN=
IMAGE=
newest_run() {
  gh run list --workflow publish.yml --event workflow_dispatch --commit "$SHA" \
    --limit 1 --json databaseId --jq '.[0].databaseId // empty'
}
SHA=$(git rev-parse HEAD) \
  && LAST=$(newest_run) \
  && gh workflow run publish.yml --ref "$(git branch --show-current)" \
  && for attempt in $(seq 12); do
    sleep 5
    NEW=$(newest_run)
    if [ -n "$NEW" ] && [ "$NEW" != "$LAST" ]; then RUN=$NEW; break; fi
  done
gh run watch "${RUN:?The run did not start}" --exit-status \
  && IMAGE=$(gh run view "$RUN" --log | grep -o 'ghcr.io/evalve-app/evalve-backend@sha256:[a-f0-9]\{64\}' | head -1)
echo "${IMAGE:?No image}"
```

`LAST` is the newest run of the commit from before your dispatch. The loop waits up to one minute for a newer run, so it never takes an earlier run of the same commit for the new one.

The block dispatches only when the lookup of `LAST` worked, and it polls only when the dispatch worked. It reads the image only after `gh run watch` reports a successful run. After each failure, `IMAGE` is empty and the last line prints an error, not an image.

The workflow pushes the image with the tag `dev-<commit sha>` and makes no release. `IMAGE` is its pinned reference. The image is public, like the image of a release.

Do not change the version of the backend in the branch. The dashboard and the Evalve MCP build the install command of the Evalve MCP from that version, and a version with no `v*` tag gives a command that fails.

### Take a snapshot first

Take a snapshot when the branch changes `src/evalve_backend/migrations.py` or `src/evalve_backend/setup_database.py`. A migration has no way back, and `setup-database` runs with the master login before each backend start.

For any other branch, the snapshot is your choice. Without it, you cannot return to the data from before the test when the code of the branch writes wrong rows.

```sh
SNAP="evalve-$(date -u +%Y%m%d%H%M%S)-$(openssl rand -hex 6)"
aws rds create-db-snapshot --profile evalve --region <region> --db-instance-identifier evalve \
  --db-snapshot-identifier "$SNAP" --tags Key=ManagedBy,Value=evalve \
  && aws rds wait db-snapshot-available --profile evalve --region <region> --db-snapshot-identifier "$SNAP" \
  && echo "Snapshot ready: $SNAP"
```

Each command runs only when the command before it worked. Deploy the image only after the line "Snapshot ready". With no such line, there is no snapshot that you can restore: find the cause and run the block again.

Keep this snapshot ID. It has the form of a snapshot ID of `evalve down`, which `up --restore` needs. The snapshot holds the database of Kitaru and the database of the backend. It costs storage until you delete it.

### Deploy, check, and return to the release

```sh
evalve up --backend-image "${IMAGE:?IMAGE is empty}"
curl -s https://<hostname>/evalve/health
evalve up --backend-image default
```

An empty `--backend-image` removes the backend, so the first command stops when `IMAGE` is empty. Before you answer the "Apply Evalve" question, check that `up` prints your image with "(pinned)". After `up`, `image` in the health reply is your image. Only the backend container restarts.

The pin stays in S3 state. Each later `up`, from any install, deploys the image of the branch again until you run `evalve up --backend-image default`.

The return to the release does not undo:

- a migration that the branch applied;
- rows that the code of the branch wrote, in the database of the backend or of Kitaru;
- what `setup-database` of the branch changed.

The backend never applies a migration number twice, and it does not compare the SQL. It skips each number that the database has, with no error. When a branch applied migration 16 on the deployment, each later image must have the same SQL as migration 16: the release, a second branch, and the same branch after a change. An image with a different migration 16 starts on the schema of the first one. It fails later, when it needs a table or a column that is not there. Before you deploy such an image, restore the snapshot. In the branch, put a correction in the next number.

### Restore the snapshot

Restore when the branch damaged rows, or when the next image does not work with a migration that the branch applied. The next image is the release or a second branch. A restore needs the snapshot of [Take a snapshot first](#take-a-snapshot-first). A restore gives a new Elastic IP and a new hostname, and you lose all data that Kitaru and the backend wrote after the snapshot.

`up --restore` needs the restore metadata of a snapshot, and only `down` writes that metadata. So take the deployment down, and copy the metadata of its snapshot for yours:

1. Run `evalve down`. It prints the ID of a second snapshot.
2. Write the metadata of your snapshot. Set `DOWN_SNAP` to the snapshot ID that `down` printed:

   ```sh
   BUCKET=evalve-state-<account>-<region>
   DOWN_SNAP=<snapshot ID of down>
   ENGINE_VERSION=$(aws rds describe-db-snapshots --profile evalve --region <region> \
     --db-snapshot-identifier "${SNAP:?SNAP is empty}" --query 'DBSnapshots[0].EngineVersion' --output text)
   aws s3 cp --profile evalve --region <region> \
     "s3://$BUCKET/evalve/snapshots/${DOWN_SNAP:?DOWN_SNAP is empty}.json" down.json \
     && jq --arg id "$SNAP" --arg version "${ENGINE_VERSION:?ENGINE_VERSION is empty}" \
       '.snapshot_id = $id | .configuration.database_engine_version = $version' down.json > "$SNAP.json" \
     && aws s3api put-object --profile evalve --region <region> --bucket "$BUCKET" \
       --key "evalve/snapshots/$SNAP.json" --body "$SNAP.json" \
       --server-side-encryption AES256 --if-none-match '*'
   ```

   Each command runs only when the command before it worked, so a failed download uploads nothing. The upload refuses to replace a file. If you uploaded a wrong file, delete the file of your snapshot and run the commands again. Do not delete the file of `DOWN_SNAP`:

   ```sh
   aws s3api delete-object --profile evalve --region <region> --bucket "$BUCKET" \
     --key "evalve/snapshots/${SNAP:?SNAP is empty}.json"
   ```

3. Restore, with the release image:

   ```sh
   evalve up --restore "${SNAP:?SNAP is empty}" --backend-image default
   ```

   If the image of the branch was pinned when you ran `down`, the metadata holds that pin. Without `--backend-image default`, the restore then deploys that image again, and it applies its migration again.

An empty `--restore` gives an `up` with no restore, so the command stops when `SNAP` is empty.

If the metadata is wrong, `up --restore` stops before the "Apply Evalve" question, with nothing created. Then `evalve up --restore "$DOWN_SNAP"` is still valid: it restores the database as it was at `down`.

After the Terraform apply of a restore starts, Evalve accepts only the snapshot of that restore, until the restore ends. If the restore fails then, fix the cause and run the same command again. Evalve refuses `evalve down` and the restore of another snapshot, also of `DOWN_SNAP`.

This procedure was not run on a deployment. It follows the checks of `src/evalve/backup.py`.

### The CLI and Terraform from a branch

`uv sync` makes an editable install in `.venv` of the checkout, so `.venv/bin/evalve` runs the working tree:

```sh
git fetch && git rebase origin/main \
  && uv sync \
  && scripts/check.sh \
  && git status --short \
  && git diff origin/main
```

Each command runs only when the command before it worked. Continue only after the line "All local checks pass." and after you read the diff. After a failed rebase or a failed `uv sync`, an older `.venv/bin/evalve` can run a working tree that you did not check. Then apply:

```sh
.venv/bin/evalve up
```

- **Rebase first.** A branch from before a pin change puts the older dashboard and the older backend back.
- **`up` prints the Terraform plan only after the "Apply Evalve" question.** It applies that plan with no second question, so the `git diff` is your review. Answer `N` to stop with no change.
- **The `git diff` does not show an untracked file.** `up` runs the working tree, and it applies each Terraform file of `infra/`, tracked or not. Read each file that `git status --short` marks with `??`, or commit first.
- **A change to `infra/bootstrap.sh.tftpl` or `infra/refresh.py` replaces EC2.** The return to the release replaces it again.
- **Do not test a new Terraform or provider version on the deployment.** The installed CLI can refuse the changed state.

To return to the release, run `evalve up` with the installed CLI.

`evalve build` copies the Supervisor of the CLI that runs it. `<checkout>/.venv/bin/evalve build` in an agent repository, with the full path of the checkout, gives an agent image with the Supervisor of the branch. That agent image and its agent version stay on the deployment.

### The dashboard from a branch

The dev server of `evalve-ui` sends its requests to the deployment that `KITARU_URL` names, so nothing is installed on the server:

```sh
KITARU_URL=https://<hostname> npm run dev
```

Set `KITARU_URL`: the default host in `vite.config.ts` does not answer. Leave `EVALVE_URL` unset, also in a `.env` file: when it is set, the dev server sends the `/evalve` requests there. Each write in the page changes the data of the deployment.

This does not test what Caddy does, the install of the bundle by `up`, or the page that the Teammates load. When the page needs a backend of a branch, deploy that image first.

### The Evalve MCP from a branch

In an agent repository for tests, add the package from a commit, not from a tag:

```sh
uv add "evalve-mcp @ git+https://github.com/evalve-app/evalve-backend@<commit sha>#subdirectory=evalve-mcp"
uv run evalve-mcp setup --server https://<hostname>/evalve
```

The package installs the CLI at the commit in `evalve-mcp/pyproject.toml`, not at your checkout of `evalve-deploy`. The Evalve MCP warns only when its major or minor version differs from the backend, so it gives no warning for a branch with the version of the release.

Nothing is installed on the server, but each tool of the Evalve MCP acts on a deployment. `evalve_loop_start` starts a real Loop on the deployment that `--server` names. The Loop runs Fargate tasks and costs money.

`evalve_agent_build` pushes an agent image and registers an agent version, and both stay on the deployment. It uses `--server` only when it finds no `KITARU_API_URL`. A `KITARU_API_URL` in the environment of the Evalve MCP, or in the file that `env_file` names, wins, and it can name another deployment. Before you call the tool, check that each of the two has no `KITARU_API_URL`, or the URL of the test deployment.

## Local checks

```sh
scripts/check.sh
```

The script runs the Python unit tests and the Terraform format, validate and test commands. It stops at the first failure. The `Local checks` GitHub Actions workflow runs the same script on every push and pull request.

The real-engine tests intentionally run automatically whenever Docker or
Podman is on `PATH`, including in CI. The engine must be running. The first
pulls `python:3.11-slim` from Docker Hub and builds an AMD64 fixture, so it
needs registry access and uses emulation on an ARM machine. The second pulls
`docker.io/library/registry:2`, runs it as a container on the network of the
engine, pushes a small image to it with a real login and logout, and compares
the registered digest with the digest that the registry gives. Podman refuses
HTTP also for a loopback registry, so the test gives Podman a `registries.conf`
that marks the test registry as insecure. A registry outage or rate
limit can fail these checks. When neither engine is installed, only these
tests are skipped. Run them on their own with
`PYTHONPATH=src python3 -m unittest discover -s tests -p test_build_engine.py`.
With both engines installed, the tests use Docker. To test Podman, run them
with a `PATH` that has no `docker`.

To run all checks before each commit, enable the hook one time per clone:

```sh
git config core.hooksPath .githooks
```

The Terraform tests use a mocked AWS provider. The live pilot verifies HTTPS, teammate sign-in and recording, and the full backup and restore workflow in AWS.
