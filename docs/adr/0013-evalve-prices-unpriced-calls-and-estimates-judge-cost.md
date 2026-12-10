# Evalve prices unpriced calls and meters Judge usage

Status: accepted. Decided 2026-12-07 in a grilling session. Story [sc-696](https://app.shortcut.com/team-4-1/story/696). The epic [08 Draft PR, Loop Optimization, UI](https://app.shortcut.com/team-4-1/epic/675), section "Loop cost", builds it. Changed on 2026-12-07 to match what stories [sc-698](https://app.shortcut.com/team-4-1/story/698) and [sc-699](https://app.shortcut.com/team-4-1/story/699) built in the backend: the daily refresh of the price catalog (point 2), the Judges of an LLM provider (point 5), the model that Preflight keeps for a TypeSafe Judge (point 6), and the charge of an incomplete Run (point 11).

This ADR changes points 23, 24, 26 and 29 of [ADR 0010](0010-a-loop-passes-on-the-mean-pass-k-of-the-cohort.md): what the budget counts and how the backend works out the cost of a Run. ADR 0010 has a dated note at those points.

The accrued spend of a Loop had one source: Kitaru's `session.cost`. Kitaru leaves that cost null when any `llm_call` node of the session is unpriced, and the Run was then charged its whole estimate. The evaluations of Judges were never counted. We decided that the backend prices the unpriced model calls from their tokens, and that it counts a Judge cost estimate for each evaluation by a Judge. We chose this because the budget is the one guard for cost (ADR 0010), and it guards well only when the accrued spend is close to the real spend.

The terms Loop, Run, Judge, Judge cost estimate, Preflight, Coding agent, Evalve backend and Operator are in `GLOSSARY.md`.

## Decision

### Pricing

1. **When.** When Kitaru leaves a session's cost null, the backend reads the `llm_call` nodes of the session. A call with a cost keeps it. The backend prices each other call from its tokens: input, output and cached input. It uses the model of the call, or the requested model when the call has none, and the time of the call.
2. **The sources, in order.**
   1. The override table `MODEL_PRICES` in the backend source (`pricing.py`). It is keyed by the exact model name and holds USD rates per million tokens. A change to the table is a PR and a release.
   2. The price catalog of `genai-prices>=0.3,<0.4`. The backend starts with the catalog of the package. It fetches the catalog when it starts and then every 24 hours. When a fetch fails, it keeps the bundled catalog or the last catalog that it fetched.
3. **The provider.** Kitaru's `model_provider` is free text. The table `PROVIDER_IDS` maps it, with case and spaces at the two ends ignored, to the provider ids of genai-prices. A provider that is not in the table is matched by the model name only.
4. **A call that stays unpriced** makes the cost of its Run incomplete. The Run keeps today's charge: the higher of its cost and the estimate of the Run. A session that has fewer `llm_call` nodes than its `llm_call_count` is incomplete in the same way.

### Judges

When collecting a Run, Evalve prices provider-reported usage from the evaluator's own model calls.
The evaluator sends one complete report per task attempt using its Kitaru task credential.
It includes each call's stable ID, provider, exact model and input and output token counts,
with any cache reads and writes broken out. It can include the provider call's start time.
Evalve verifies the task and attempt through stock Kitaru and stores the report in its own
database. An identical retry succeeds. Collection charges each verified attempt once, even
when one task writes several verdicts or reports usage and then gets requeued. A report for
a verified Run task can also contribute spend when that task's verdict is missing or skipped.

5. **Which evaluator is a Judge.** An evaluator is a Judge when one of these is true:
   * the start field `judge_models` lists it;
   * its provider is `typesafe`;
   * its provider is in `PROVIDER_IDS`, such as `openai` or `anthropic`.

   The provider is compared with case and spaces at the two ends ignored. During collection, a usage report also identifies the evaluator as a Judge. A start whose `judge_models` names an evaluator that the Loop did not select is refused.
6. **The model of a Judge.** The backend takes the first of these that gives a model:
   1. `judge_models[<evaluator reference>]`, where the reference is the `name@version` of the evaluator.
   2. `evaluator_params.model`.
   3. For `typesafe`, the newest priced `jev-` model of the provider `typesafe` in the price catalog. Preflight chooses it and keeps it for the whole Loop, so a later refresh of the catalog does not change it. A Loop stored before this kept no model, and uses the newest one each time.
7. **The fallback cost of one evaluation.** When usage is absent or unusable, the backend prices the tokens of point 9 with the model of point 6, the provider of the evaluator and the sources of point 2. When the Judge has no model, or the catalog cannot price its model, the start field `judge_estimate_usd` gives the cost of each evaluation. With no `judge_estimate_usd`, the cost is unknown: it counts as $0, and the evaluator reference goes into `judge_cost_unknown`. An evaluator task that writes several results for one session is one evaluation.
8. **An unknown Judge cost** gives a warning in the Preflight and in the status. It does not refuse the start. The warning of the Preflight stays until a Run evaluates the Judge, because a refresh of the catalog can price it later.

### The estimate

9. **The tokens of one evaluation by a Judge**, from the session that it evaluates:
   * Input = 2 × (`input_tokens` / `llm_call_count`) + `output_tokens` + 1,000, with whole-number division and an `llm_call_count` of at least 1.
   * Output = 300.

   The two numbers are the named constants `JUDGE_PROMPT_TOKENS` and `JUDGE_OUTPUT_TOKENS`. They are tuned after the live check of the release.

### Accounting

10. **The cost of a Run** is its recorded cost plus its Judge cost estimate. The recorded cost includes the cost from Kitaru, recovered model-call costs, and metered Judge cost. The accrued spend of a Loop uses this cost. The estimate of each Run at the Preflight includes a Judge cost estimate for each session of the cohort. The next-Run forecast takes the maximum of the applicable Preflight estimate, previous Run estimates and collected Run costs for the same model in the Loop.
11. **An incomplete Run** is charged as in ADR 0010 point 24, with the cost of point 10. When no worker claimed an agent task, the charge includes the recorded and estimated Judge costs.

## Considered options

* **An env var for the override prices.** Rejected: it needs a change in `evalve-deploy` and a step for the Operator. A change to the table in the backend source is a PR and a release.
* **No price fetch at runtime: only the catalog of the package version.** The grilling session chose it, to avoid a network call. Replaced in sc-699 by a fetch at the start and every 24 hours, so that a new model gets a price without a release. A failed fetch keeps the last catalog, and a Loop keeps the `jev-` model that its Preflight chose.
* **"A non-null `provider` means a Judge".** Rejected: a hand-written Judge may have no provider, and a provider can be a deterministic tool. Only `typesafe` and the providers of `PROVIDER_IDS` mean a Judge. The coding agent names the model of any other Judge in `judge_models`.
* **Only `judge_models` and `typesafe` mean a Judge** (the grilling session). Replaced in sc-699: an evaluator of an LLM provider asks an LLM, and it is a Judge even when the coding agent does not list it.
* **Refusing the start when the cost of a Judge is unknown.** Rejected: the warning is enough, and a Loop with such a Judge can still run.
* **Reading the Judge cost from Kitaru.** Not possible: Kitaru records none. `EvaluationResponse` has no usage field, and evaluator tasks record no nodes.

These are out of scope of this decision:

* Accounting for each session.
* A dollar estimate before the start.

## Consequences

* The dashboard and MCP distinguish metered Judge cost from the fallback estimate. A custom Judge can opt in by reporting its provider usage.
* A model that is in neither the override table nor the catalog keeps the old charge.
* Prices can change while a Loop runs, when the catalog is refreshed. The model of a TypeSafe Judge does not change.
* The backend makes a network call to the source of the genai-prices catalog at its start and once a day.
* ADR 0010 point 29 stays: the cost decides nothing. Only the budget uses it.
