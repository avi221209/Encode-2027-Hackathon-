# SpendRight AI — Ordered Task Checklist

> **Execution rule:** Do NOT start `/build` until `SPEC.md` and `tasks/plan.md` are reviewed and approved. Every task is scoped to <= 5 files and ends with a runnable verification command.

## Phase 1: Foundation & Contracts

- [ ] **Task 1: Initialize locked folder structure and Python 3.13 + `uv` project config**
  - **Acceptance:** Directories `data/raw/`, `data/processed/`, `ml/spendright_ml/`, `web/css/`, `web/js/`, `web/data/`, `tests/ml/`, `tests/web/`, and `.github/workflows/` exist; `ml/pyproject.toml` pins Python `>=3.13,<3.14`, runtime dependencies, and `spendright-ml` CLI entrypoint; `uv sync` succeeds cleanly.
  - **Verify:** `cd ml && uv sync --all-extras && uv run python --version`
  - **Files:** `ml/pyproject.toml`, `ml/uv.lock`, `data/raw/.gitkeep`, `data/processed/.gitkeep`, `ml/spendright_ml/__init__.py`

- [ ] **Task 2: Implement JSON schemas and contract validators**
  - **Acceptance:** `ml/spendright_ml/schemas.py` enforces the exact `creators.json` (`Creator_01..N`, `is_simulated`, `trend_scout`, `influencer_intel` `[P10, P50, P90]`, `campaign_auditor`, `conflict_resolution`) and `eval_report.json` (4 mandatory `check_id`s) contracts, including quantile monotonicity (`p10 <= p50 <= p90`) and `FLAGGED => eligible_for_auto_allocation == false`.
  - **Verify:** `cd ml && uv run pytest ../tests/ml/test_schemas.py -v`
  - **Files:** `ml/spendright_ml/schemas.py`, `tests/ml/test_schemas.py`

### Checkpoint: Foundation
- [ ] Folder layout matches `SPEC.md`; `uv sync` and `test_schemas.py` pass.

---

## Phase 2: Offline ML Pipeline & Backtest Evaluation (`ml/`)

- [ ] **Task 3: Build raw dataset generator/manifest and `Creator_01..N` anonymizer**
  - **Acceptance:** `data/raw/` holds deterministic raw campaign history + benchmark manifest; `ml/spendright_ml/ingest.py` writes processed tables to `data/processed/`, strips all PII, maps creators deterministically to `Creator_01..Creator_N`, and attaches clearly flagged simulated fee cards (`is_simulated: true`, `fee_disclosure`).
  - **Verify:** `cd ml && uv run pytest ../tests/ml/test_ingest.py -v`
  - **Files:** `data/raw/campaign_episodes.csv`, `data/raw/creator_benchmarks.json`, `ml/spendright_ml/ingest.py`, `tests/ml/test_ingest.py`

- [ ] **Task 4: Implement Trend Scout, Influencer Intel (`[P10, P50, P90]`), Campaign Auditor, and Conflict Resolver**
  - **Acceptance:** `trend_scout.py` computes momentum score/label/velocity; `influencer_intel.py` estimates calibrated `[P10, P50, P90]` conversions/revenue/ROI/reach with strict monotonicity; `campaign_auditor.py` scores trust/anomalies and sets `VERIFIED`/`CAUTION`/`FLAGGED`; `conflict_resolver.py` detects inter-agent conflicts (`HYPE_VS_TRUST`, etc.) and produces deterministic `multiplier_applied` + `note`.
  - **Verify:** `cd ml && uv run pytest ../tests/ml/test_agents.py -v`
  - **Files:** `ml/spendright_ml/trend_scout.py`, `ml/spendright_ml/influencer_intel.py`, `ml/spendright_ml/campaign_auditor.py`, `ml/spendright_ml/conflict_resolver.py`, `tests/ml/test_agents.py`

- [ ] **Task 5: Implement Python reference deterministic optimizer (`optimizer_ref.py`)**
  - **Acceptance:** Exact `₹1,000`-step 0-1 constrained knapsack solver respects `budget_inr` (default `1000000`), `risk_mode`, `included_creator_ids`, `excluded_creator_ids`, `required_niches`, `niche_min_share_pct`, `min_creators`, `max_creators`, blocks `FLAGGED` creators by default, exports golden parity fixtures for JS tests, and returns structured `INFEASIBLE` diagnostics when constraints conflict.
  - **Verify:** `cd ml && uv run pytest ../tests/ml/test_optimizer_ref.py -v`
  - **Files:** `ml/spendright_ml/optimizer_ref.py`, `tests/ml/test_optimizer_ref.py`

- [ ] **Task 6: Implement 4-check backtest evaluator (`backtest.py`) and CLI (`cli.py`)**
  - **Acceptance:** `backtest.py` executes all 4 mandatory checks (`interval_calibration`, `optimizer_uplift_vs_baselines`, `auditor_fraud_precision_recall`, `conflict_resolution_and_determinism`) on held-out episodes; `cli.py` generates schema-validated `web/data/creators.json` and `web/data/eval_report.json` with deterministic `reproducibility_hash`.
  - **Verify:** `cd ml && uv run spendright-ml run --raw-dir ../data/raw --processed-dir ../data/processed --out-dir ../web/data && uv run pytest ../tests/ml/test_backtest.py -v`
  - **Files:** `ml/spendright_ml/backtest.py`, `ml/spendright_ml/cli.py`, `tests/ml/test_backtest.py`, `web/data/creators.json`, `web/data/eval_report.json`

### Checkpoint: ML Artifacts & Backtest Gate
- [ ] All `tests/ml/*.py` pass; `web/data/eval_report.json` reports `overall_status: "PASS"` (`4/4` checks).

---

## Phase 3: Browser Core — Optimizer Parity & Bounded LLM Bridge (`web/js/`)

- [ ] **Task 7: Implement `web/js/data-loader.js` and `web/js/optimizer.js` with cross-runtime parity tests**
  - **Acceptance:** `data-loader.js` validates loaded `creators.json` and `eval_report.json` structure; `optimizer.js` produces **0 INR discrepancy** and identical creator selections/totals/quantiles as `optimizer_ref.py` across all golden test scenarios (including `₹10,00,000` default, niche minimums, exclusions, and infeasible cases).
  - **Verify:** `node --test tests/web/optimizer.test.js`
  - **Files:** `web/js/data-loader.js`, `web/js/optimizer.js`, `tests/web/optimizer.test.js`

- [ ] **Task 8: Implement `web/js/llm-bridge.js` with strict Parse/Narrate boundary and numeric guardrail**
  - **Acceptance:** `parseGoalOrPushback()` extracts only validated `GoalConstraints` JSON (supporting both optional REST LLM and deterministic offline fallback); `narratePlan()` generates plain-English summary strictly from frozen `AllocationPlan`; `verifyNarrativeGrounding()` blocks/replaces any prose containing ungrounded numbers not present in deterministic state.
  - **Verify:** `node --test tests/web/llm_bridge.test.js`
  - **Files:** `web/js/llm-bridge.js`, `tests/web/llm_bridge.test.js`

### Checkpoint: Core Logic & Non-Negotiable Rule Verification
- [ ] `node --test tests/web/*.test.js` passes 100%; Python/JS parity and hallucinated-number rejection verified.

---

## Phase 4: Zero-Dependency Netlify UI & Export (`web/`)

- [ ] **Task 9: Create `web/index.html`, `web/css/tokens.css`, and `web/css/app.css`**
  - **Acceptance:** Clean, responsive, high-contrast brand-manager UI with zero external CSS/JS/CDN imports; includes single-sentence goal input, editable constraint chips, KPI summary bar (`₹10,00,000` budget, allocated, reserve, `[P10, P50, P90]`), creator roster cards (simulated fee badge, momentum, `[P10, P50, P90]`, trust status, conflict note), pushback + diff panel, 4-check proof drawer, and approval/print view.
  - **Verify:** Manual & automated check confirming zero external asset URLs in `web/index.html` and CSS files.
  - **Files:** `web/index.html`, `web/css/tokens.css`, `web/css/app.css`

- [ ] **Task 10: Implement `web/js/renderer.js`, `web/js/main.js`, and `web/js/exporter.js`**
  - **Acceptance:** Full non-technical brand manager flow works end-to-end (AC-1..AC-8): plain-language sentence -> constraint chips -> deterministic `₹10,00,000` plan -> plain-language pushback with Before/After diff -> 4-check backtest proof drawer -> approved plan lock & JSON/CSV export. All numeric DOM nodes bind strictly to deterministic data.
  - **Verify:** `node --test tests/web/e2e_flow.test.js` (plus live browser inspection via Chrome DevTools during `/build`)
  - **Files:** `web/js/renderer.js`, `web/js/main.js`, `web/js/exporter.js`, `tests/web/e2e_flow.test.js`

### Checkpoint: End-to-End Brand Manager Acceptance
- [ ] Non-technical brand manager flow passes AC-1..AC-8 end-to-end on static HTTP server.

---

## Phase 5: CI/CD & Final Verification

- [ ] **Task 11: Add `.github/workflows/ci.yml` and verify full pipeline**
  - **Acceptance:** GitHub Actions workflow runs `uv sync`, regenerates/verifies `web/data/creators.json` and `web/data/eval_report.json`, runs `pytest`, runs `node --test`, checks `eval_report.json` `overall_status == "PASS"`, and verifies `web/` has zero external dependencies.
  - **Verify:** Run all CI steps locally in sequence and confirm exit code `0`.
  - **Files:** `.github/workflows/ci.yml`, `tests/web/static_audit.test.js`

### Checkpoint: Complete
- [ ] All tests pass, `eval_report.json` 4/4 `PASS`, zero code-review/PatchLock blockers, ready for `/ship`.
