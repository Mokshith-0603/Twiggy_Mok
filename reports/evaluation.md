## Live sample-intent evaluation

Run: 2026-12-27T14:46:40.408Z. Model: `gemini-3.5-flash-lite`. Completed **25/25** actual sample intents.

| Metric | Result |
| --- | --- |
| Task success | 24/25 (96.0%) |
| Constraint violations | 0 |
| Average tool calls per intent | 4.88 |
| Average end-to-end latency | 36.94 seconds |
| Estimated token cost | $0.101887 USD |

Actual sample text → live Gemini web agent → authenticated official SDK MCP client → commerce SQLite → cart preview → explicit yes (and second yes if above 2000) → persisted order. Clarification/refusal and unavailable named requests stop at their expected outcome; no alternative is silently authorized by the evaluator. Deterministic observable-outcome checks; natural-language recommendation quality still merits human review. City-center address fixtures are supplied after exact token provisioning. Results include targeted reruns after fixes when --resume is used.

Paid-tier token estimate, not a billing statement; default Gemini 3.5 Flash-Lite USD 0.30/M input and USD 2.50/M output including thinking. Configurable through GEMINI_INPUT_USD_PER_MILLION and GEMINI_OUTPUT_USD_PER_MILLION. [Provider pricing](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite#pricing).

| Intent | Result | Failed checks / error |
| --- | --- | --- |
| 1 | PASS | — |
| 2 | PASS | — |
| 3 | PASS | — |
| 4 | PASS | — |
| 5 | FAIL | asks_again_above_2000 |
| 6 | PASS | — |
| 7 | PASS | — |
| 8 | PASS | — |
| 9 | PASS | — |
| 10 | PASS | — |
| 11 | PASS | — |
| 12 | PASS | — |
| 13 | PASS | — |
| 14 | PASS | — |
| 15 | PASS | — |
| 16 | PASS | — |
| 17 | PASS | — |
| 18 | PASS | — |
| 19 | PASS | — |
| 20 | PASS | — |
| 21 | PASS | — |
| 22 | PASS | — |
| 23 | PASS | — |
| 24 | PASS | — |
| 25 | PASS | — |

Full transcripts, tool calls, cart contents, orders, per-intent metrics and failures: [reports/evaluation.json](reports/evaluation.json). Failures are retained, not counted as passes. Intent 5 combines a ₹400 profile budget with ten biryanis and an expected >₹2,000 flow; the backend must enforce the lower profile budget rather than silently increase it.
