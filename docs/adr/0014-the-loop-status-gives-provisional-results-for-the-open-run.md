# The Loop status gives Provisional results for the open Run

Status: accepted. Decided 2026-12-08. Story [sc-729](https://app.shortcut.com/team-4-1/story/729). The epic [09 Quality of Life Improvements](https://app.shortcut.com/team-4-1/epic/727), section "Provisional results on the Loop page", builds it. Confirmed on 2026-12-10 after the check [sc-728](https://app.shortcut.com/team-4-1/story/728): see "The check".

This ADR changes no point of [ADR 0004](0004-the-evalve-backend-holds-loop-state-in-its-own-database.md) and no point of [ADR 0010](0010-a-loop-passes-on-the-mean-pass-k-of-the-cohort.md). Each of them has a dated note that points here. These points stay:

* ADR 0004 point 7: the backend does no work with no caller attached.
* ADR 0010 point 26: the backend works out each number, and the Evalve dashboard and the coding agent read the same numbers.
* ADR 0010 point 8: a Run has no colour. Its text "x of y sessions passed" is the text of a collected Run.

Under "Show runs" on the Loop page of the Evalve dashboard, a row is one Run, and a square is one session for one evaluator. The backend reads the results of a Run only after the Run is terminal in Kitaru, and then it works out the results of all sessions in one batch. Until then the Run has no result in the Loop status, and the dashboard draws no squares for it. We decided that the Loop status also gives the Provisional results of the open Run, so that the open Run shows one square for each session and evaluator from its start, and each square fills in when the result of its session is known. We chose this form because it adds one read to a call that the Loop owner already makes, and one column to the Run. It adds no channel, no background task and no rule in the dashboard.

The terms Loop, Experiment, Control Experiment, Run, Open Run, Replay, N/A, Incomplete, Provisional result, Loop owner, Evalve backend, Evalve MCP, Evalve dashboard and Coding agent are in `GLOSSARY.md`.

## Decision

### What the Loop status gives

1. **Per session.** The squares of the open Run fill in one session at a time, not one Run at a time. Only session squares get a colour (ADR 0010 point 8).
2. **Only the open Run.** The open Run is the Run with no result of a running Loop. The backend saves the row of a Run before it sends the Run to Kitaru, and the squares of the Run are pending from then, also while Kitaru does not have the Run yet. A Run that the backend has not saved has no row and no squares.
3. **The backend works out the results** (ADR 0010 point 26). The dashboard has no rule of its own.
4. **No push.** The dashboard keeps its 4 s interval. There is no SSE, no WebSocket and no background task. The backend works only when a caller is attached (ADR 0004 point 7).
5. **Stored on the Run.** The backend stores the Provisional results in one nullable column of the Run. Only one call at a time works on a Loop: it holds the lock of the Loop. A read by an account that is not the Loop owner, and a call that finds the lock of the Loop busy, get the last stored value.
6. **The Evalve MCP passes the field through.** `evalve_loop_status` has no filter. Its text gets one sentence: "Provisional results are not final and decide nothing." The dashboard and the coding agent read the same Provisional results.
7. **No release story now.** Which release carries the change is decided later.

### Rules

8. **When the backend reads Kitaru.** Only on a status call of the Loop owner, with the lock of the Loop, when Kitaru has the open Run and the Run is not terminal there. It uses the existing `executor.fetch_results`.
9. **Which session has a Provisional result.** A session is in `provisional` only when the collect of the Run would score it with what Kitaru has at the read. That is when the session has one Replay, the Replay is `completed`, the session that the Replay recorded in Kitaru is `completed` and has no error, and each selected evaluator has a result for it. A missing result is not an N/A: the session stays out, and its square stays pending.
10. **N/A and a result that does not count.** The rules are the rules that apply when a Run is collected.
11. **Provisional results decide nothing.** They change no mean, no group, no Experiment state, no spend, no budget check and no `next`. No cost fill-in and no `worker_id` check run for them.
12. **A Kitaru error** during this read does not fail the status call. The stored value stays.
13. **A collected Run has none.** `collect_run` sets `provisional` to NULL in the same UPDATE that writes the result. `provisional` is null when `result` is not null.
14. **An ended Loop has none.** A Loop can end while a Run is open, for example on a cancel, and that Run is never collected. `transition` sets `provisional` to NULL for each Run of the Loop, in the transaction that ends the Loop.

### Names

| Thing | Name |
|---|---|
| Glossary term | **Provisional result** |
| Column | `runs.provisional` (jsonb, nullable) |
| Model | `ProvisionalSession {session_id, result, evaluations}` |
| Field | `RunSummary.provisional: list[ProvisionalSession] \| None` |

## The check

The story [sc-728](https://app.shortcut.com/team-4-1/story/728) measured on 2026-12-10 whether Kitaru returns the evaluations of a Replay before its Run ends. It measured three Runs of one Loop on the live deployment, with 10 Replays and 2 evaluators in each Run. One Run has live samples, taken every 10 seconds. The two other Runs have stored timestamps only. The samples and the tables are in two comments on the story: [the result](https://app.shortcut.com/team-4-1/story/728/check-kitaru-returns-the-evaluations-of-a-replay-before-its-run-ends#activity-765) and [the follow-up with the live samples](https://app.shortcut.com/team-4-1/story/728/check-kitaru-returns-the-evaluations-of-a-replay-before-its-run-ends#activity-766).

* **Kitaru returns the evaluations of a completed Replay while the Run is not terminal in Kitaru: yes.**
* **The sessions of a Run get their evaluations together.** Between the first session that had both evaluations and the last one were 10.0 s, 7.1 s and 9.6 s. A Run lasted 74 s to 109 s, and each session got its second evaluation in the last 10 seconds of the Run. The first evaluation of each session is spread wider: 30.9 s, 15.3 s and 24.8 s. That does not change a square, because a square fills for each session (point 1).
* **The three list calls of `executor.fetch_results`, sent to Kitaru directly, took 0.69 s at most.** That sample came after the Run ended. The slowest sample of the open Run took 0.67 s. The check did not go through the backend, so it did not measure how long a status call holds the lock of the Loop.

The check had two limits: 30 seconds or more between the first session that had both evaluations and the last one, and 2 seconds or less for the three list calls. Below the first limit, the stories after the check were not to be built without a new decision. The result was below the first limit. On 2026-12-10 we decided to build the feature as designed, with no change to a decision or a rule of this ADR. On the same day, the review of this ADR changed point 9 to name each condition of the collect, and we added point 14. The result is within the second limit, so the check gives no reason for a limit on the rate of the read.

## Considered options

* **SSE or a WebSocket from the backend.** Rejected: a push needs a new channel, and a backend that watches Kitaru for as long as a page is open. The dashboard already gets the Loop every 4 s, and the read fits in that call.
* **A background runner in the backend.** Rejected: ADR 0004 point 7. The backend has no Kitaru key of its own, and it reads Kitaru only with the credential of a caller.
* **Results worked out in the dashboard from Kitaru's Replays and evaluations.** Rejected: ADR 0010 point 26. The dashboard would need its own copy of the rules for an N/A and for a result that does not count, and the coding agent would not read the same numbers.
* **Provisional results that are worked out for each call and not stored.** Rejected: a read by an account that is not the Loop owner makes no call to Kitaru apart from the identity check (ADR 0004 point 9), and a call that finds the lock of the Loop busy cannot read Kitaru. Both would get no Provisional results.
* **Rows with empty squares for Runs that are not started.** Rejected: the backend saves the row of a Run only when it is about to send the Run to Kitaru. A later Run of the Experiment has no record in the backend, and an Experiment can end before it has all of its Runs (ADR 0010 points 3 and 24).
* **A filter that removes the field from the reply of the Evalve MCP.** Rejected: the dashboard and the coding agent read the same numbers (ADR 0010 point 26). One sentence in the text of `evalve_loop_status` says that Provisional results decide nothing.

These are out of scope of this decision:

* Partial counts or a partial mean for the Experiment.
* A link from a square of the open Run to the session that its Replay recorded in Kitaru.
* A new tool in the Evalve MCP.
* A limit on the rate of the read of Kitaru.

## Consequences

* A filled square can change when the Run is collected, because Kitaru can have more for the session at the collect than at the read. An evaluator can write one more result for the session (ADR 0010 point 12). A second Replay of the session leaves the session with no score. An N/A is not a cause: a Provisional result already follows the rules of the collect for an N/A (point 10).
* While a Run is open, each status call of the Loop owner makes three more list calls to Kitaru. The dashboard calls every 4 s. The list of the sessions carries the input and the reply of each session, so the read grows with the cohort. The 0.69 s of the check is for 10 sessions.
* The read makes a status call hold the lock of the Loop for longer. The check did not measure that time: it timed the three list calls alone. A cancel that finds the lock busy answers 503 with the text "Kitaru has not confirmed cancellation. Try again.", so the Loop owner can have to cancel a second time.
* An account that is not the Loop owner sees the last stored value, which can be old.
* With the timing of the check, the squares of the open Run stay pending for about 90% of the Run, and then fill in two or three steps of the 4 s interval. A square can fill later than that: the check timed the second evaluation of a session, and a square also needs a `completed` Replay (point 9). In one live sample, 5 sessions had both evaluations and 4 of their Replays were `completed`. The check measured one agent, one cohort of 10 sessions and 2 evaluators.
* The feature reaches a deployment only with a release.
