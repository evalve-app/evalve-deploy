# Evalve approves the digest of each Worker base image in the CLI source

Status: accepted on 2026-11-30 by [sc-555](https://app.shortcut.com/team-4-1/story/555). Not implemented yet.

`evalve build` starts each Agent image from the Worker base image of the Kitaru version of the server. Until now it pulled that image by the Docker Hub tag `zenmldocker/kitaru-worker:<version>`, and a tag can be given new content. The source of the `evalve` CLI now holds one Approved digest for each Kitaru version that we approved. `evalve build` pulls the Worker base image by that digest and refuses a team image that does not start with its layers. We chose this so that a moved tag cannot enter an Agent image without a pull request to this repo.

## The threat

We close one event: the tag gives a different image than the one we approved. The publisher, a person with the publisher's Docker Hub token, Docker Hub, or a proxy between the builder and the registry can cause it.

We do not close these, and the README says so:

- **The image was already bad when we approved it.** The approval is trust on first use, made once in review.
- **The builder's machine or engine lies.** A CLI cannot defend against the machine on which it runs.
- **The team Dockerfile replaces parts of the Worker base image or the tools of the image checks** (`find`, `/usr/local/bin/python3`, `/usr/bin/timeout`). The Dockerfile is trusted project code, as sc-244 decided. The checks do not change.
- **The mapping is changed.** It is as strong as the review of this repo and the way a person installs the CLI, as for the pins of the server, the backend and the dashboard.

If the approved image disappears from Docker Hub, each build stops until a pull request approves a new digest.

## The decision

1. **The mapping.** A mapping of Kitaru version to Approved digest in the CLI source. The Deployment does not supply it: the server that tells the builder its version must not also tell the builder which digest to trust.
2. **The digest.** The digest of the `linux/amd64` manifest, not of the index. It names the image that runs on Fargate, and a new build of only the `linux/arm64` image changes nothing for us. For 0.27.6 it is `sha256:8a87c1e8cc5b8deff7645b6478205d6b4dc73f1d97ef230766808e2319d766ea`, read from Docker Hub on 2026-11-30.
3. **The entries.** One entry for each Kitaru version that we approved, so that a newer CLI can build for a Deployment that has not upgraded. An entry holds exactly one digest: a list would make the layer check accept more than one base. If Kitaru builds a version again, a pull request replaces the digest by the procedure of point 4. An entry is removed only to revoke a version.
4. **The update.** The pull request that changes the server pin also adds the entry. The reviewer resolves the tag on a second machine and confirms the digest. The reviewer also does two manual checks of the origin: the commit in the build provenance of the image is the release tag of that version in `zenml-io/kitaru`, and the push date of the tag has not changed since the release. A test fails if the Kitaru version of the server pin has no entry. The Python code gets a constant for that version, which a second test compares with `infra/variables.tf`. The README has the procedure.
5. **An unknown version.** `evalve build` refuses, also with `--no-push`. There is no flag that supplies a digest: the builder must not supply the trust. The message names the version and says to upgrade the CLI.
6. **The team Dockerfile.** Its `FROM` line stays as the team wrote it, with the version tag. `evalve build` pulls the Approved digest, gives it the local name `docker.io/zenmldocker/kitaru-worker:<version>`, builds, and requires the team image to start with the layers of the approved image. The layer check is the enforcement. The local name only lets the short name of a `FROM` line resolve.
7. **Revocation.** A removed or replaced entry stops new builds only. Agent images already in the repository of a Deployment stay registered.
8. **The audit label.** The final layer adds `app.evalve.worker-base-digest=<Approved digest>` to each Agent image, so that an Operator can find the Agent images built from a revoked digest. The label is audit information and proves nothing by itself.

## Considered options

- **Signed provenance.** Rejected for now: there is no signature to verify. On 2026-11-30, `zenmldocker/kitaru-worker` and `zenmldocker/kitaru-server` had no cosign signature, no Notary data and no GitHub attestation. Each `linux/amd64` image has one BuildKit provenance statement, which is not signed, and the release workflow has no signing step. We decide again if Kitaru starts to sign its images.
- **A copy of the approved image in our own registry.** Deferred: a digest already gives the integrity, and a copy only adds availability. It can come later with no change to the mapping.
- **A lock file in each agent repository, written on the first build.** Rejected: nobody approves the digest, each repository trusts the tag on a different day, and each person who can commit to the agent repository chooses the base.
- **`--build-context` to replace the base in the build.** Rejected: its key must equal the `FROM` string exactly, and a different spelling does nothing with no error (Podman 5.8.9).
- **Our own build of the worker image from the Kitaru source, or builds in CI in place of builds on the machine of a Teammate.** Rejected: both replace build behavior that sc-244 agreed, at many times the cost.

## Consequences

- A new Kitaru version needs a CLI release before a Teammate can build an Agent image for it. `up` deploys only the Kitaru version that this repo pins, so that release is necessary in each case.
- If Kitaru builds a version again, for example with a patched OS layer, builds continue with the old approved image until a pull request changes the entry.
- Podman 5.8.9 gives the same layers for a pull by this digest as for a pull by the tag, and makes no local tag. Docker is not verified yet. A test in CI runs the digest pull, the local name, and a build with a short and a full `FROM` on Docker. If Docker cannot use the local name, point 6 is decided again before a merge.
