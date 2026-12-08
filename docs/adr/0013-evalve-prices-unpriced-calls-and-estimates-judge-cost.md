# Evalve prices unpriced calls and makes a Judge cost estimate

Status: accepted. Decided 2026-12-07 in a grilling session. Story [sc-696](https://app.shortcut.com/team-4-1/story/696). The epic [08 Draft PR, Loop Optimization, UI](https://app.shortcut.com/team-4-1/epic/675), section "Loop cost", builds it.

This ADR changes points 23, 26 and 29 of [ADR 0010](0010-a-loop-passes-on-the-mean-pass-k-of-the-cohort.md): what the budget counts and how the backend works out the cost of a Run. ADR 0010 has a dated note at those points.

The accrued spend of a Loop has one source today: Kitaru's `session.cost`. Kitaru leaves that cost null when any `llm_call` node of the session is unpriced, and the Run is then charged its whole estimate. The evaluations of Judges are never counted. We decided that the backend prices the unpriced model calls from their tokens, and that it counts a Judge cost estimate for each evaluation by a Judge. We chose this because the budget is the one guard for cost (ADR 0010), and it guards well only when the accrued spend is close to the real spend.

The terms Loop, Run, Judge, Judge cost estimate, Preflight, Coding agent, Evalve backend and Operator are in `GLOSSARY.md`.

## Decision

### Pricing

1. **When.** When Kitaru leaves a session's cost null, the backend prices the `llm_call` nodes of the session from their tokens.
2. **The sources, in order.**
   1. The override table `MODEL_PRICES` in the backend source (`pricing.py`). A change to the table is a PR and a release.
   2. `genai-prices>=0.3,<0.4`, with the prices of the package version. The backend fetches no prices at runtime.
3. **The provider.** Kitaru's `model_provider` is free text. A table maps it to the provider ids of genai-prices. A provider that is not in the table is matched by the model name only.
4. **A call that stays unpriced** keeps today's charge: the Run is charged the higher of its recorded cost and the estimate of the Run.

### Judges

5. **Which evaluator is a Judge.** An evaluator is a Judge when the start field `judge_models` lists it, or when its provider is `typesafe`.
6. **The model of a Judge.** The backend takes the first of these that gives a value:
   1. `judge_models[<evaluator reference>]`, where the reference is the `name@version` of the evaluator.
   2. `evaluator_params.model`.
   3. For `typesafe`, the newest `jev-` model of the provider `typesafe` in genai-prices.
   4. The start field `judge_estimate_usd`, a cost for each evaluation.
   5. Otherwise $0, and the evaluator reference goes into `judge_cost_unknown`.
7. **An unknown Judge cost** gives a warning in the Preflight and in the status. It does not refuse the start.

### The estimate

8. **The tokens of one evaluation by a Judge**, from the session that it evaluates:
   * Input ≈ 2 × (`input_tokens` / `llm_call_count`) + `output_tokens` + 1,000.
   * Output = 300.

   The two numbers are the named constants `JUDGE_PROMPT_TOKENS` and `JUDGE_OUTPUT_TOKENS`. They are tuned after the live check of the release.
9. **The price.** The backend prices these tokens with the model of point 6 and the sources of point 2.

### Accounting

10. **The cost of a Run** is its recorded cost plus its Judge cost estimate. The recorded cost is Kitaru's cost with the calls that the backend priced. The accrued spend of a Loop and the estimate of each Run use this cost. A Run stored before this change keeps its recorded cost.

## Considered options

* **An env var for the override prices.** Rejected: it needs a change in `evalve-deploy` and a step for the Operator. A change to the table in the backend source is a PR and a release.
* **The hourly price fetch of genai-prices.** Rejected: it adds a network call, and the prices of one Loop could change while it runs.
* **"A non-null `provider` means a Judge".** Rejected: a hand-written Judge may have no provider. The coding agent names its model in `judge_models`.
* **Refusing the start when the cost of a Judge is unknown.** Rejected: the warning is enough, and a Loop with such a Judge can still run.
* **Reading the Judge cost from Kitaru.** Not possible: Kitaru records none. `EvaluationResponse` has no usage field, and evaluator tasks record no nodes.

These are out of scope of this decision:

* Accounting for each session.
* A dollar estimate before the start.
* Reading the real cost of a Judge from its provider.

## Consequences

* The Judge cost estimate is an estimate. Kitaru records no Judge tokens, so the accrued spend can be higher or lower than the real spend.
* A hand-written Judge is counted only when the coding agent names its model in `judge_models`, or gives `judge_estimate_usd`.
* A model that is in neither the override table nor genai-prices keeps the old charge.
* The prices change only with a release of the backend: a new override, or a new version of genai-prices.
* ADR 0010 point 29 stays: the cost decides nothing. Only the budget uses it.
