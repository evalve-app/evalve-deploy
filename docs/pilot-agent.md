# Pilot agent on the AWS server

The names of what a Loop of the pilot agent uses on the AWS Kitaru server. Set up in [sc-281](https://app.shortcut.com/team-4-1/story/281) on 2026-11-30.

The pilot agent is StudyBot, in [`evalve-app/JavaScript-chatbot`](https://github.com/evalve-app/JavaScript-chatbot).

| What | Name | ID |
| --- | --- | --- |
| Agent | `studybot` | `01a1f691-8092-7361-ae57-c8fe7bd795cb` |
| Agent version | `studybot` v2, commit `91297dd` | `01a22ee2-a2a3-75ee-ac7c-14cbdfd9564c` |
| Cohort version | `scope-handling` v1, 16 sessions | `01a1f710-de7b-716b-be38-3bc42a220f41` |
| Default connection, provider `openai` | `openai-judge` | `01a22eef-165d-75af-800f-67412308607f` |

The agent version has the agent image `sha256:6154bdec340472b8ae580af5bfc94e2e9545b758321754e2d91683bcd3811a7c`, the supervisor contract version 1, the Kitaru secrets `OPENAI_API_KEY` and `DATABASE_URL`, and `OPENAI_MODEL=gpt-4o-mini`.

## Gating evaluators

| Evaluator | Version ID | Judge |
| --- | --- | --- |
| `studybot-professional-response` v1 | `01a22ee8-b23c-77b4-8e77-eaa014c61fcd` | Yes: provider `openai`, connection schema |
| `studybot-pedac-grounding` v1 | `01a22ee8-b70b-739b-be2a-5ddaa0f35bea` | Yes: provider `openai`, connection schema |
| `studybot-concise-response` v1 | `01a22ee8-bbab-75dc-9ad0-16ba98aad76a` | No |

The judges get the key of `openai-judge`, unless a Loop gives a `connection_id`.

## Tool policy

```json
{"default": {"type": "history", "scope": "baseline", "on_miss": "error_result"}}
```

## Deployment

`loop_task_egress_ports` is `[5432]`, so a Loop task reaches the Neon database of the pilot agent.
