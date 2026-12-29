# VouchAI — EnCode 2027 ("Spend It Right")

**Live Demo:** [vouch-aii.netlify.app](https://vouch-aii.netlify.app) · **GitHub Repo:** [avi221209/Encode-2027-Hackathon-](https://github.com/avi221209/Encode-2027-Hackathon-)

**VouchAI** turns a single plain-language campaign brief into an audited, downside-aware creator spending plan (`₹10,00,000` default workflow) backed by out-of-time chronological evaluation, calibrated `[P10, P50, P90]` LightGBM quantile forecasts, and zero-dependency static web execution.

## Preview & Demo

- **Walkthrough Video:** [Watch / Download Demo Walkthrough (`docs/assets/demo-walkthrough.mp4`)](https://github.com/avi221209/Encode-2027-Hackathon-/raw/main/docs/assets/demo-walkthrough.mp4)

| Draft Plan & Provenance Pill (`1280×800`) | 3-Agent Debate & Budget-Cut Diff (`1280×800`) |
| :---: | :---: |
| ![VouchAI Draft Plan](docs/assets/desktop-plan.png) | ![VouchAI Debate & Pushback Diff](docs/assets/desktop-debate-diff.png) |

| Backtest Validation Drawer (`1280×800`) | Responsive Mobile View (`375×812`) |
| :---: | :---: |
| ![VouchAI Validation Drawer](docs/assets/desktop-validation.png) | ![VouchAI Mobile View](docs/assets/mobile-view.png) |

## Real-Data Evaluation Snapshot (`web/data/eval_report.json`)

| Check / Dimension | Real-Data Observed Result |
| :--- | :--- |
| **Dataset** | `2,423` real public YouTube Trending episodes across `32` anonymized creators (`1,734` train / `689` held-out test, `0` leaked rows) |
| **Chronological Accuracy** | `MAE 0.4162`, `RMSE 0.5832`, `MdAPE 29.90%` (`PASS`) |
| **Baseline Gains** | `−4.49% MAE` vs. rolling avg (`0.4358`), `−20.53% MAE` vs. rule-based heuristic (`0.5238`) (`PASS`) |
| **80% Calibration** | `76.92%` coverage via asymmetric Split-CQR (up from `76.2%` raw; `10.30%` below P10, `12.77%` above P90) (`PASS`) |
| **₹10,00,000 Backtest** | **FAIL (`+5.68%` simulated ROI uplift < `15.0%` floor):** VouchAI `3.65x` (`42.03` views/₹, `0.001883` conv/₹, `₹3.65` rev/₹) vs. Naive top training-median views `3.45x` (`51.34` views/₹, `0.001964` conv/₹, `₹3.45` rev/₹). **Equal-AOV sensitivity (`₹2,000`):** `+29.50%` simulated ROI uplift (`5.09x` vs. `3.93x`, **PASS**) |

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
│   ├── data_loader.py         # Real YouTube auto-detect + CI seed fallback, SHA-256 anonymization, chronological split
│   ├── real_ingest.py         # Snapshot deduplication, niche/tier mapping, pre-post text signals, simulated fee cards
│   ├── train_intel.py         # LightGBM Quantile Regression (0.1, 0.5, 0.9) + train-only TimeSeriesSplit CV & CQR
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

## Public Dataset Source, Anonymization & Honest Limitations

- **Real Public Dataset Source:** Trained and evaluated on real public YouTube trending creator post histories combining:
  - [`astune/text_info_trending_youtube_videos_2019-04-15_to_2020-04-15`](https://huggingface.co/datasets/astune/text_info_trending_youtube_videos_2019-04-15_to_2020-04-15) (video titles, tags, category IDs, channel titles, publish timestamps)
  - [`jettisonthenet/timeseries_trending_youtube_videos_2019-04-15_to_2020-04-15`](https://huggingface.co/datasets/jettisonthenet/timeseries_trending_youtube_videos_2019-04-15_to_2020-04-15) (`videostats.csv` deduplicated per `video_id` by keeping strictly the latest `fetch_date` snapshot).
  - Active slice: **`32` distinct channels** (`2,423` post episodes after 3-post warm-up, `1,734` train `2019-04-16..2020-01-18` vs. `689` held-out test `2020-01-19..2020-04-14`).
  - **CI Fallback:** Raw downloaded datasets in `data/raw/` are gitignored. When `data/raw/` is empty (such as on GitHub Actions CI), `ml/data_loader.py` falls back cleanly to `ml/seed_raw.py` without overwriting real local datasets.
- **Creator Anonymization (`Creator_01..Creator_N`):** `ml/real_ingest.py` and `ml/data_loader.py` sort unique channel names by SHA-256 hash order and map them to `Creator_01..Creator_N`, stripping all real channel names, video IDs, titles, descriptions, and tags before writing `data/processed/` or `web/data/creators.json`.
- **Simulated Proxy & Commercial Fields (`is_simulated: true`):** Public trending datasets do not include private sponsorship pricing, exact subscriber counts per upload, or conversion logs. Fee cards (`quoted_fee_inr`), inferred follower bands (`follower_band`), and commercial conversion/revenue/ROI proxies are transparently derived from historical views/engagement and explicitly flagged in JSON and UI.
- **Honest Real-Data Limitations:**
  - *Trending-only selection bias:* Every video in this dataset reached YouTube Trending, so non-trending baseline uploads from the same channels are unobserved.
  - *Right-tail viral skew:* Real creator views exhibit heavy viral tails (`MdAPE 29.90%`, `12.77%` of test posts above `P90` after asymmetric Split-CQR calibration, `76.92%` empirical 80% coverage).
  - *Static conversion & AOV sensitivity:* Realized INR ROI backtest figures rely on simulated commercial conversion rates applied to real held-out views and engagement rates. Using identical `web/js/optimizer.js` scoring on the flagship sunscreen brief, Check 4 **FAILS** the `15%` floor (`+5.68%` simulated ROI uplift) under niche-specific AOVs (`₹1,450–₹2,900`), while an equal `₹2,000` AOV sensitivity run yields `+29.50%` simulated ROI uplift (`PASS`).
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
This writes processed splits to `data/processed/` and exports `web/data/creators.json` (`32` anonymized creators when the real dataset is present in `data/raw/`, or `24` creators in CI fallback mode) and `web/data/eval_report.json` (chronological split accuracy, rolling average & rule-based heuristic baseline comparison, empirical 80% `[P10, P90]` interval calibration, and `₹10,00,000` budget backtest + equal-AOV sensitivity vs. naive top training-median views picks).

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

---

## v2 Production Roadmap

1. **Eliminate Trending-Only Selection Bias:** Ingest non-trending baseline uploads via YouTube Data API v3 so channel forecasts observe routine mid-tail performance alongside breakout hits.
2. **Multi-Platform Normalization & Weekly Automation:** Normalize engagement priors across Instagram Reels, YouTube Shorts, and TikTok with scheduled weekly GitHub Actions data refreshes.
3. **Closed-Loop Attribution & Live Rate Cards:** Replace simulated benchmark fee cards (`is_simulated: true`) with signed first-party negotiated rate cards, UTM click logs, and post-campaign conversion actuals.
4. **Serverless Live Inference:** Add a lightweight inference endpoint to score ad-hoc creator handles on the fly while preserving deterministic budget allocation and narrative provenance guarantees.
