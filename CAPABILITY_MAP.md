# Capability Map: SpendRight AI (EnCode 2027 — "Spend It Right")

SpendRight AI spans five independently testable capabilities with a strict acyclic dependency graph.

| Module id | Responsibility | Depends on |
|---|---|---|
| `ml-pipeline` | Ingest raw campaign/creator data from `data/raw/`, anonymize to `Creator_01..N`, generate simulated fee cards, run Trend Scout, Influencer Intel (`[P10, P50, P90]`), Campaign Auditor, Conflict Resolver, and 4 backtest checks; export `web/data/creators.json` & `web/data/eval_report.json`. | — |
| `optimizer-core` | Deterministic budget-allocation engine (knapsack / constrained utility solver over `[P10, P50, P90]`, trust eligibility, conflict multipliers, and user constraints) with identical math in Python reference (`ml/`) and Vanilla ES6+ JS (`web/js/optimizer.js`). | `ml-pipeline` (JSON contracts) |
| `llm-bridge` | Strictly bounded plain-language goal/pushback parser (`parseGoalOrPushback`) and grounded plan narrator (`narratePlan`) with numeric-provenance verification and deterministic zero-key local fallback. | `optimizer-core` |
| `web-ui` | Zero-dependency Vanilla HTML5, CSS3, ES6+ JS static web app in `web/` for Netlify: single-sentence goal input, creator inspection, pushback & diff loop, 4-check backtest proof drawer, and ₹10,00,000 plan approval/export. | `ml-pipeline`, `optimizer-core`, `llm-bridge` |
| `ci-verification` | Automated Python (`pytest` via `uv`), JS (`node --test`), cross-runtime parity, schema validation, and static security/dependency checks in `tests/` and `.github/workflows/ci.yml`. | `ml-pipeline`, `optimizer-core`, `llm-bridge`, `web-ui` |

## Build Order

`ml-pipeline` -> `optimizer-core` -> `llm-bridge` -> `web-ui` -> `ci-verification`

## Boundary Rules

- Dependency arrows point strictly left-to-right; `web-ui` never calls Python at runtime (it consumes static `web/data/creators.json` and `web/data/eval_report.json` on Netlify).
- `llm-bridge` never computes, modifies, or invents any number shown in `web-ui`.
- Every numeric value rendered in `web-ui` originates exclusively from `web/data/creators.json`, `web/data/eval_report.json`, or `web/js/optimizer.js` (plus user-specified budget/constraint inputs).
