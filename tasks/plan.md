# Implementation Plan: SpendRight AI

## Overview

Build **SpendRight AI** for the EnCode 2027 ("Spend It Right") hackathon across five dependency-ordered capabilities: an offline Python 3.13 (`uv`) ML & backtest pipeline (`ml/`), a shared deterministic budget-allocation solver (`optimizer_ref.py` + `web/js/optimizer.js`), a strictly bounded LLM goal-parser/narrator bridge (`web/js/llm-bridge.js`), a zero-dependency Vanilla HTML5/CSS3/ES6+ static web app for Netlify (`web/`), and automated CI verification (`tests/` + `.github/workflows/ci.yml`).

## Architecture Decisions

1. **Exact Discrete 0-1 Knapsack Optimizer (`₹1,000` Step Grid)**:
   - *Decision*: Quantize creator fees and budget constraints to `₹1,000` units and solve with deterministic dynamic programming (with exact tie-breaking by `trust_score DESC`, `quoted_fee_inr ASC`, `creator_id ASC`).
   - *Rationale*: On `₹10,00,000` (`1,000` units) and `N <= 50` creators, DP runs in `< 2ms` in both Python and Vanilla JS with zero external solver dependencies (no SciPy/PuLP needed in the browser) and guarantees **0 INR cross-runtime drift**.
2. **Static Artifacts + Client-Side Deterministic Re-Optimization**:
   - *Decision*: Run `ml/` offline to emit `web/data/creators.json` and `web/data/eval_report.json`; run re-optimization and pushback diffs live in `web/js/optimizer.js`.
   - *Rationale*: Enables zero-backend Netlify deployment, sub-50ms pushback responsiveness, and complete auditability of every displayed number.
3. **LLM Parse/Narrate Sandwich with Numeric Whitelist Guardrail**:
   - *Decision*: `llm-bridge.js` wraps optional REST LLM calls (and deterministic local fallback) with strict JSON constraint parsing on input and `verifyNarrativeGrounding()` numeric-token whitelisting on output.
   - *Rationale*: Enforces the non-negotiable rule mechanically rather than relying solely on prompt instructions.
4. **Seeded Reproducible Synthetic/Benchmark Dataset in `data/raw/`**:
   - *Decision*: Provide a transparent, deterministic raw dataset generator/manifest in `data/raw/` with realistic campaign episodes (including intentional `HYPE_VS_TRUST` conflicts and synthetic anomaly pods) and clearly flagged simulated fee cards (`is_simulated: true`).
   - *Rationale*: Makes all 4 mandatory backtest checks (`eval_report.json`) genuinely computable, reproducible (`reproducibility_hash`), and verifiable in CI without leaking private creator PII.

## Dependency Graph

```text
[1. Workspace, Schemas & Raw/Processed Data Contract]
        │
        ├──▶ [2. ML Pipeline: Ingest, Trend Scout, Intel, Auditor, Conflict Resolver]
        │           │
        │           ├──▶ [3. Reference Optimizer + 4-Check Backtest Evaluator -> creators.json & eval_report.json]
        │           │
        │           └──▶ [4. JS Deterministic Optimizer + Parity Test Suite]
        │                       │
        │                       └──▶ [5. Bounded LLM Bridge + Grounding Guardrails]
        │                                   │
        │                                   └──▶ [6. Zero-Dep Netlify Web UI + Export + E2E Verification]
        │                                               │
        │                                               └──▶ [7. GitHub Actions CI Pipeline]
```

## Task List

### Phase 1: Foundation & Contracts
- [ ] Task 1: Initialize locked folder structure and Python 3.13 + `uv` project configuration
- [ ] Task 2: Lock JSON schemas and validators in `ml/spendright_ml/schemas.py`

### Checkpoint: Foundation
- [ ] Directory layout matches `SPEC.md`; `uv sync` succeeds; schema validators pass unit tests on contract fixtures

### Phase 2: Offline ML Pipeline & Backtest Evaluation (`ml/`)
- [ ] Task 3: Build raw dataset manifest/loader and `Creator_01..N` anonymizer with simulated fee card flags
- [ ] Task 4: Implement Trend Scout, Influencer Intel (`[P10, P50, P90]`), Campaign Auditor, and Conflict Resolver
- [ ] Task 5: Implement Python reference deterministic optimizer (`optimizer_ref.py`)
- [ ] Task 6: Implement 4-check backtest evaluator (`backtest.py`) and CLI (`cli.py`) generating `web/data/creators.json` & `web/data/eval_report.json`

### Checkpoint: ML Artifacts & Backtest Gate
- [ ] `uv run spendright-ml run` emits valid `web/data/creators.json` and `web/data/eval_report.json`
- [ ] All 4 mandatory backtest checks report `PASS`; `uv run pytest tests/ml` passes 100%

### Phase 3: Browser Core — Optimizer Parity & Bounded LLM Bridge (`web/js/`)
- [ ] Task 7: Implement `web/js/optimizer.js` + `web/js/data-loader.js` with Python/JS parity test suite
- [ ] Task 8: Implement `web/js/llm-bridge.js` (bounded goal/pushback parser, grounded narrator, numeric guardrail, offline fallback)

### Checkpoint: Core Logic & Non-Negotiable Rule Verification
- [ ] `node --test tests/web/*.test.js` confirms `0` INR difference vs. `optimizer_ref.py` across golden cases
- [ ] Numeric grounding guardrail rejects mocked LLM hallucinations in automated tests

### Phase 4: Zero-Dependency Netlify UI & Export (`web/`)
- [ ] Task 9: Build `web/index.html`, `web/css/tokens.css`, `web/css/app.css` for brand-manager workflow
- [ ] Task 10: Build `web/js/renderer.js`, `web/js/main.js`, and `web/js/exporter.js` (goal -> plan -> pushback diff -> 4-check proof drawer -> ₹10,00,000 approval & export)

### Checkpoint: End-to-End Brand Manager Acceptance
- [ ] Browser E2E verification passes AC-1 through AC-8 from single sentence to approved ₹10,00,000 spending plan
- [ ] Zero external CSS/JS/font/CDN dependencies in `web/`

### Phase 5: CI/CD & Final Verification
- [ ] Task 11: Add `.github/workflows/ci.yml` and Netlify static config (`netlify.toml`) and verify full CI suite locally

### Checkpoint: Complete
- [ ] All `tests/ml` and `tests/web` suites pass; `eval_report.json` 4/4 `PASS`; PatchLock/code review clean

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Python vs. JS floating-point tie-breaking divergence | High | Quantize fees/budgets to integer `₹1,000` units and round utility scores deterministically (`Math.round(x * 100)`); enforce cross-runtime golden-fixture parity tests in CI. |
| LLM invents or alters performance numbers in prose or parse output | High | Strict schema validator on `parseGoalOrPushback`, numeric-whitelist check `verifyNarrativeGrounding` on `narratePlan`, and DOM rendering bound solely to deterministic state. |
| Complex user pushback constraints yield infeasible ₹10,00,000 budget | Medium | Return structured `INFEASIBLE` diagnostics (e.g., required creators cost ₹X > ₹10,00,000) with one-click constraint relaxation suggestions. |
| External LLM API unavailable during hackathon demo or CI | Medium | Built-in deterministic local parser + template narrator provides seamless zero-key demo and deterministic CI testing. |
| Accidental PII leakage in creator IDs or raw data | High | Automated regex/PII scan test in `tests/ml/` verifying `^Creator_\d{2,}$` across all exported records. |

## Open Questions (For User Review Before `/build`)

1. Should `web/` include an optional Netlify serverless proxy function (`netlify/functions/llm.mjs`) for BYOK/env-var LLM calls, or keep `web/` strictly client-side with an optional in-app API key drawer + built-in deterministic fallback? (Current plan assumes client-side optional key + deterministic fallback to keep the exact folder structure clean.)
2. Target creator pool size `N`: is `N = 24` creators (6 niches x 4 tiers, with 3–4 `CAUTION` and 2–3 `FLAGGED` profiles) ideal for demonstrating `₹10,00,000` trade-offs?
