# SpendRight AI — EnCode 2027 ("Spend It Right")

**SpendRight AI** turns a single plain-language campaign brief into an audited, downside-aware creator spending plan (`₹10,00,000` default workflow) backed by out-of-time chronological evaluation, calibrated `[P10, P50, P90]` LightGBM quantile forecasts, and zero-dependency static web execution.

---

## Core Architecture & Numeric Provenance Rule

1. **Offline ML & Evaluation (`ml/`):** Python `3.13` (`uv`) ingests public creator post histories (`data/raw/`), engineers strictly pre-post lagged features, trains LightGBM Quantile Regressors (`alpha = 0.1, 0.5, 0.9` with internal train-only CQR calibration), runs **Trend Scout**, **Campaign Auditor**, and deterministic **Conflict Resolution**, and exports static JSON artifacts:
   - `web/data/creators.json`
   - `web/data/eval_report.json`
2. **Zero-Dependency Static Frontend (`web/`):** Vanilla HTML5, CSS3 (`web/styles.css`), and ES6+ modules (`web/app.js`, `web/js/*.js`) deploy directly to Netlify (`netlify.toml`, `publish = "web"`).
3. **Strict Numeric Provenance:** Plain-language brief parsing and pushback only extract user constraints (`budgetInr`, audience focus, inclusions/exclusions, risk mode). Every budget figure, view interval `[P10, P50, P90]`, ROI multiple, and evaluation metric on screen comes strictly from `web/data/creators.json`, `web/data/eval_report.json`, and the deterministic `₹1,000`-step 0-1 knapsack solver (`web/js/optimizer.js`), verified by `verifyNarrativeGrounding()`.

---

## Project Structure

```text
.
├── .github/workflows/ci.yml   # Python compileall, Pyrefly, evaluate.py schema check, pytest, node --check & node --test
├── netlify.toml               # Static Netlify publish configuration (publish = "web")
├── DESIGN.md                  # Editorial finance/media-buying design tokens & WCAG AA contrast rules
├── SPEC.md                    # System specification, JSON schemas & acceptance criteria
├── data/
│   ├── raw/                   # Raw public creator post history & simulated fee card benchmarks
│   └── processed/             # Anonymized chronological train/test splits & lagged feature tables
├── ml/
│   ├── pyproject.toml         # Python 3.13 + uv environment definition
│   ├── data_loader.py         # Handle anonymization (Creator_01..N), simulated fee flags, chronological split
│   ├── train_intel.py         # LightGBM Quantile Regression (0.1, 0.5, 0.9) + CQR calibration
│   ├── agents.py              # Trend Scout (4w vs 12w) & Campaign Auditor (z-score/IQR + brand fit)
│   ├── resolver.py            # Deterministic 50% cap conflict resolution & knapsack reference solver
│   ├── checks.py              # The 4 mandatory EnCode backtest check builders
│   └── evaluate.py            # Pipeline runner exporting web/data/creators.json & eval_report.json
├── web/
│   ├── index.html             # Single-workspace brand manager UI (Goal, Draft, Pushback, Validation Drawer)
│   ├── styles.css             # Self-contained editorial stylesheet (zero external assets)
│   ├── app.js                 # Coordinator & ES6 barrel exports
│   ├── js/                    # formatters.js, parser.js, optimizer.js, reasoning.js, narrative.js, render.js
│   └── data/                  # Generated creators.json & eval_report.json
└── tests/
    ├── ml/                    # pytest unit & integration tests
    └── web/                   # Node 24 built-in test runner suite
```

---

## Anonymization, Simulated Fees & Neutral Audit Framing

- **Creator Anonymization (`Creator_01..Creator_24`):** `ml/data_loader.py` deterministically maps sorted creator handles to `Creator_01..Creator_24`, strips `raw_handle` and rewrites `post_id` prior to writing `data/processed/` or `web/data/creators.json`, and exposes only coarse `follower_band` ranges in public JSON.
- **Simulated Fee Cards (`is_simulated: true`):** Every creator fee card carries `"is_simulated": true` and `"fee_disclosure": "Simulated benchmark fee card (not a live creator quote)"` in JSON and displays `"Simulated fees · Real public post histories"` / `"Simulated fee"` disclosures in the UI.
- **Neutral Audit Framing:** Statistical view bursts or thin comment/share depth are framed strictly as `"Needs Review — something to check, not an accusation"` and capped at `50%` (`1` test post instead of `3`) when `Trend Scout` is `Rising` and `Influencer Intel` is strong (`HYPE_VS_AUDIT_REVIEW`).

---

## Exact Reproduction Steps

### Prerequisites
- Python `3.13+` and `uv` (`>= 0.10`)
- Node.js `24+`

### 1. Reproduce ML Evaluation & Generate JSON Artifacts
```bash
cd ml
uv sync --frozen
uv run python seed_raw.py
uv run python evaluate.py
```
This writes processed splits to `data/processed/` and exports `web/data/creators.json` (24 creators) and `web/data/eval_report.json` (`4/4 PASS`: chronological split accuracy, rolling average & LLM-heuristic baseline comparison, empirical 80% `[P10, P90]` interval calibration, and `₹10,00,000` budget backtest vs. naive most-followed picks).

### 2. Run Type Checking & All Tests
```bash
# Python static types + pytest suite
cd ml
uv run pyrefly check
uv run python -m pytest ../tests/ml -v

# Frontend JS syntax & deterministic logic tests (from repo root)
cd ..
node --check web/app.js
node --test tests/web/app.test.js
```

### 3. Preview Locally or Deploy to Netlify
```bash
python -m http.server 4173 --directory web
# Open http://127.0.0.1:4173
```
For Netlify, connect the repository directly—[netlify.toml](netlify.toml) sets `publish = "web"` with zero build command required.
