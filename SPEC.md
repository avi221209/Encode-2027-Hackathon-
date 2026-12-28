# Spec: SpendRight AI (EnCode 2027 — "Spend It Right")

## 1. Objective

SpendRight AI helps a non-technical brand manager turn a single plain-language campaign goal into an auditable, downside-aware, approved **₹10,00,000** creator spending plan—with full uncertainty bands (`[P10, P50, P90]`), fraud/trust vetting, multi-agent conflict resolution, and out-of-sample backtest proof.

### Target User
- **Non-technical Brand Manager** (marketing lead without ML, SQL, or Python skills) allocating a brand campaign budget (default flagship scenario: `₹10,00,000` INR).

### Core Value Proposition
- Replaces guesswork and opaque "creator hype" with deterministic optimization over uncertainty-quantified forecasts, audited trust status, and explicit conflict-resolution penalties—while keeping the UX as simple as typing one sentence and pushing back in plain English.

---

## 2. Explicit Assumptions (Surfaced for Review)

1. **Static Netlify Hosting**: `web/` is a 100% static bundle (zero Node/npm build step, zero third-party JS/CSS libraries) served from Netlify. The Python ML pipeline (`ml/`) runs offline/in CI to produce `web/data/creators.json` and `web/data/eval_report.json`.
2. **LLM Integration Mode**: `web/js/llm-bridge.js` supports optional user-supplied/BYOK or Netlify-proxied OpenAI-compatible/Gemini REST calls via native `fetch()`, **and** ships with a deterministic local rule-based parser/narrator fallback so the entire app works offline, in CI, and in zero-secret hackathon judging without failing.
3. **Creator Pool & Simulated Fees**: Source creator records in `data/raw/` are anonymized deterministically to `Creator_01..Creator_N` (`N >= 15`, target `20–30` creators across tiers and niches so a `₹10,00,000` budget meaningfully selects 6–12 creators with trade-offs). Because real private rate cards are unavailable or sensitive, fee cards are explicitly generated/calibrated as **simulated market rate cards** and flagged `"is_simulated": true` in both JSON and UI.
4. **Currency & Locale**: Primary currency is INR (`₹`) formatted using Indian numbering (`en-IN`, e.g., `₹10,00,000`).
5. **No Backend Database**: Approved plans export cleanly to client-downloaded JSON/CSV and printable summary views (plus `localStorage` session persistence).

---

## 3. Tech Stack

- **Offline ML & Evaluation (`ml/`)**: Python `3.13` managed via `uv` (`pyproject.toml`, `uv.lock`), standard scientific stack (`numpy`, `pandas`, `scikit-learn`, `scipy`, `jsonschema`).
- **Frontend (`web/`)**: Zero-dependency Vanilla HTML5, CSS3, ES6+ JavaScript modules (`<script type="module">`) targeting modern evergreen browsers on Netlify.
- **Testing (`tests/`)**:
  - Python: `uv run pytest`
  - Frontend ES6+ JS & Parity: Node `24` built-in test runner (`node --test`) + Playwright/browser verification during build phase.
- **CI/CD**: GitHub Actions (`.github/workflows/ci.yml`).

---

## 4. Locked Project Structure

```text
.
├── .github/
│   └── workflows/
│       └── ci.yml                 # Automated CI: uv ML checks, schemas, pytest, node --test, static web audit
├── data/
│   ├── raw/                       # Immutable raw/seed datasets & source manifests
│   │   └── .gitkeep
│   └── processed/                 # Cleaned, anonymized feature tables & backtest split artifacts
│       └── .gitkeep
├── ml/
│   ├── pyproject.toml             # Python 3.13 + uv project config
│   ├── uv.lock                    # Reproducible dependency lockfile
│   └── spendright_ml/
│       ├── __init__.py
│       ├── cli.py                 # Entrypoint: ingest -> agents -> resolve -> backtest -> export JSON
│       ├── ingest.py              # Load raw data, anonymize Creator_01..N, flag simulated fee cards
│       ├── trend_scout.py         # Momentum, 30d velocity, niche saturation signals
│       ├── influencer_intel.py    # Quantile outcome estimator [P10, P50, P90]
│       ├── campaign_auditor.py    # Trust score, anomaly flags, VERIFIED/CAUTION/FLAGGED gate
│       ├── conflict_resolver.py   # Cross-agent conflict detection, multipliers, resolution notes
│       ├── optimizer_ref.py       # Reference deterministic optimizer (must match web/js/optimizer.js)
│       ├── backtest.py            # Evaluates the 4 mandatory backtest checks -> eval_report.json
│       └── schemas.py             # JSON Schema definitions & strict output validators
├── web/
│   ├── index.html                 # Single-page brand manager workspace
│   ├── css/
│   │   ├── tokens.css             # Design tokens (palette, typography, spacing, risk badges)
│   │   └── app.css                # Responsive layout, cards, comparison diff, proof drawer, print view
│   ├── js/
│   │   ├── main.js                # App state controller & event wiring
│   │   ├── data-loader.js         # Fetches & validates creators.json and eval_report.json
│   │   ├── optimizer.js           # Deterministic ES6+ budget optimizer (parity with optimizer_ref.py)
│   │   ├── llm-bridge.js          # Bounded LLM goal/pushback parser + grounded narrator + local fallback
│   │   ├── renderer.js            # Strict DOM binding (numbers bound only to deterministic data)
│   │   └── exporter.js            # Approved ₹10,00,000 plan JSON/CSV/print receipt export
│   └── data/
│       ├── creators.json          # Generated artifact consumed by web/
│       └── eval_report.json       # Generated 4-check backtest artifact consumed by web/
├── tests/
│   ├── ml/                        # pytest unit, schema, anonymization, quantile & backtest tests
│   └── web/                       # node --test unit, parity, LLM grounding, and E2E flow tests
├── CAPABILITY_MAP.md
├── SPEC.md
└── tasks/
    ├── plan.md
    └── todo.md
```

---

## 5. Locked JSON Data Contracts

### 5.1 `web/data/creators.json` Contract

**Invariants:**
1. Every creator MUST be anonymized as `Creator_01`, `Creator_02`, ..., `Creator_NN` (`^Creator_\d{2,}$`). Zero real names, `@handles`, emails, URLs, or phone numbers anywhere in the file.
2. Every `fee_card` MUST include `is_simulated`, `simulation_source`, and `fee_disclosure` so simulated rate cards are transparently flagged.
3. Quantile forecasts MUST satisfy strict monotonicity: `p10 <= p50 <= p90` for `expected_conversions`, `expected_revenue_inr`, `expected_roi_multiple`, and `expected_reach`.
4. `campaign_auditor.trust_status === "FLAGGED"` MUST force `eligible_for_auto_allocation === false`.
5. Whenever `conflict_resolution.has_conflict === true`, `conflict_resolution.note` MUST be non-empty and `multiplier_applied` MUST lie in `(0.0, 1.0]`.

#### JSON Schema (`creators.schema.json`)

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "SpendRightCreatorsDataset",
  "type": "object",
  "required": [
    "schema_version",
    "generated_at",
    "currency",
    "anonymization_policy",
    "creator_count",
    "creators"
  ],
  "additionalProperties": false,
  "properties": {
    "schema_version": { "type": "string", "const": "1.0.0" },
    "generated_at": { "type": "string", "format": "date-time" },
    "currency": { "type": "string", "const": "INR" },
    "anonymization_policy": {
      "type": "object",
      "required": ["id_pattern", "pii_removed", "fee_cards_simulated_note"],
      "additionalProperties": false,
      "properties": {
        "id_pattern": { "type": "string", "const": "Creator_01..N" },
        "pii_removed": { "type": "boolean", "const": true },
        "fee_cards_simulated_note": { "type": "string", "minLength": 10 }
      }
    },
    "creator_count": { "type": "integer", "minimum": 1 },
    "creators": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "object",
        "required": [
          "creator_id",
          "niche",
          "tier",
          "platform",
          "follower_band",
          "fee_card",
          "trend_scout",
          "influencer_intel",
          "campaign_auditor",
          "conflict_resolution"
        ],
        "additionalProperties": false,
        "properties": {
          "creator_id": { "type": "string", "pattern": "^Creator_\\d{2,}$" },
          "niche": {
            "type": "string",
            "enum": ["Tech", "Beauty", "Finance", "Lifestyle", "Food", "Gaming"]
          },
          "tier": {
            "type": "string",
            "enum": ["Nano", "Micro", "Mid", "Macro"]
          },
          "platform": {
            "type": "string",
            "enum": ["Instagram", "YouTube", "Multi"]
          },
          "follower_band": { "type": "string", "minLength": 3 },
          "fee_card": {
            "type": "object",
            "required": [
              "deliverable_type",
              "quoted_fee_inr",
              "fee_band_inr",
              "is_simulated",
              "simulation_source",
              "fee_disclosure"
            ],
            "additionalProperties": false,
            "properties": {
              "deliverable_type": { "type": "string", "minLength": 3 },
              "quoted_fee_inr": { "type": "integer", "minimum": 1000 },
              "fee_band_inr": {
                "type": "array",
                "prefixItems": [
                  { "type": "integer", "minimum": 1000 },
                  { "type": "integer", "minimum": 1000 }
                ],
                "minItems": 2,
                "maxItems": 2
              },
              "is_simulated": { "type": "boolean" },
              "simulation_source": { "type": "string", "minLength": 3 },
              "fee_disclosure": { "type": "string", "minLength": 5 }
            }
          },
          "trend_scout": {
            "type": "object",
            "required": [
              "momentum_score",
              "momentum_label",
              "velocity_30d_pct",
              "niche_saturation_index",
              "signals"
            ],
            "additionalProperties": false,
            "properties": {
              "momentum_score": { "type": "number", "minimum": 0, "maximum": 100 },
              "momentum_label": {
                "type": "string",
                "enum": ["Rising", "Steady", "Cooling", "Volatile"]
              },
              "velocity_30d_pct": { "type": "number" },
              "niche_saturation_index": { "type": "number", "minimum": 0, "maximum": 1 },
              "signals": {
                "type": "array",
                "minItems": 1,
                "items": { "type": "string", "minLength": 3 }
              }
            }
          },
          "influencer_intel": {
            "type": "object",
            "required": [
              "expected_conversions",
              "expected_revenue_inr",
              "expected_roi_multiple",
              "expected_reach",
              "historical_campaigns_count",
              "confidence_tier"
            ],
            "additionalProperties": false,
            "properties": {
              "expected_conversions": { "$ref": "#/$defs/quantileTriple" },
              "expected_revenue_inr": { "$ref": "#/$defs/quantileTriple" },
              "expected_roi_multiple": { "$ref": "#/$defs/quantileTriple" },
              "expected_reach": { "$ref": "#/$defs/quantileTriple" },
              "historical_campaigns_count": { "type": "integer", "minimum": 0 },
              "confidence_tier": {
                "type": "string",
                "enum": ["High", "Medium", "Low"]
              }
            }
          },
          "campaign_auditor": {
            "type": "object",
            "required": [
              "trust_status",
              "trust_score",
              "fraud_risk_score",
              "engagement_authenticity_ratio",
              "anomaly_flags",
              "eligible_for_auto_allocation",
              "auditor_summary"
            ],
            "additionalProperties": false,
            "properties": {
              "trust_status": {
                "type": "string",
                "enum": ["VERIFIED", "CAUTION", "FLAGGED"]
              },
              "trust_score": { "type": "number", "minimum": 0, "maximum": 100 },
              "fraud_risk_score": { "type": "number", "minimum": 0, "maximum": 1 },
              "engagement_authenticity_ratio": { "type": "number", "minimum": 0, "maximum": 1 },
              "anomaly_flags": {
                "type": "array",
                "items": { "type": "string" }
              },
              "eligible_for_auto_allocation": { "type": "boolean" },
              "auditor_summary": { "type": "string", "minLength": 5 }
            }
          },
          "conflict_resolution": {
            "type": "object",
            "required": [
              "has_conflict",
              "conflict_type",
              "conflicting_agents",
              "severity",
              "resolution_action",
              "multiplier_applied",
              "note"
            ],
            "additionalProperties": false,
            "properties": {
              "has_conflict": { "type": "boolean" },
              "conflict_type": {
                "type": "string",
                "enum": [
                  "NONE",
                  "HYPE_VS_TRUST",
                  "MOMENTUM_VS_HISTORICAL_ROI",
                  "HIGH_VARIANCE_VS_FEE",
                  "LOW_SAMPLE_VS_HIGH_MOMENTUM"
                ]
              },
              "conflicting_agents": {
                "type": "array",
                "items": {
                  "type": "string",
                  "enum": ["trend_scout", "influencer_intel", "campaign_auditor"]
                }
              },
              "severity": {
                "type": "string",
                "enum": ["none", "low", "medium", "high"]
              },
              "resolution_action": {
                "type": "string",
                "enum": [
                  "NO_ADJUSTMENT",
                  "CAP_WEIGHT",
                  "APPLY_CONSERVATIVE_P10",
                  "EXCLUDE_FROM_DEFAULT_POOL"
                ]
              },
              "multiplier_applied": { "type": "number", "exclusiveMinimum": 0, "maximum": 1 },
              "note": { "type": "string", "minLength": 3 }
            }
          }
        }
      }
    }
  },
  "$defs": {
    "quantileTriple": {
      "type": "object",
      "required": ["p10", "p50", "p90"],
      "additionalProperties": false,
      "properties": {
        "p10": { "type": "number", "minimum": 0 },
        "p50": { "type": "number", "minimum": 0 },
        "p90": { "type": "number", "minimum": 0 }
      }
    }
  }
}
```

#### Example Record (`Creator_01` and conflicted `Creator_04`)

```json
{
  "schema_version": "1.0.0",
  "generated_at": "2026-12-28T07:15:00Z",
  "currency": "INR",
  "anonymization_policy": {
    "id_pattern": "Creator_01..N",
    "pii_removed": true,
    "fee_cards_simulated_note": "All fee cards marked is_simulated=true represent calibrated market rate benchmarks, not live creator quotes."
  },
  "creator_count": 2,
  "creators": [
    {
      "creator_id": "Creator_01",
      "niche": "Tech",
      "tier": "Micro",
      "platform": "YouTube",
      "follower_band": "80K-120K",
      "fee_card": {
        "deliverable_type": "1x Integrated Video + 1x Short",
        "quoted_fee_inr": 120000,
        "fee_band_inr": [105000, 135000],
        "is_simulated": true,
        "simulation_source": "calibrated_tier_niche_rate_card_v1",
        "fee_disclosure": "Simulated benchmark fee card (not a live creator quote)"
      },
      "trend_scout": {
        "momentum_score": 82.4,
        "momentum_label": "Rising",
        "velocity_30d_pct": 19.6,
        "niche_saturation_index": 0.34,
        "signals": [
          "30-day average views up +19.6%",
          "Save-to-view ratio in top quartile for Tech"
        ]
      },
      "influencer_intel": {
        "expected_conversions": { "p10": 145, "p50": 210, "p90": 295 },
        "expected_revenue_inr": { "p10": 261000, "p50": 378000, "p90": 531000 },
        "expected_roi_multiple": { "p10": 2.18, "p50": 3.15, "p90": 4.43 },
        "expected_reach": { "p10": 42000, "p50": 61000, "p90": 89000 },
        "historical_campaigns_count": 14,
        "confidence_tier": "High"
      },
      "campaign_auditor": {
        "trust_status": "VERIFIED",
        "trust_score": 91.5,
        "fraud_risk_score": 0.08,
        "engagement_authenticity_ratio": 0.94,
        "anomaly_flags": [],
        "eligible_for_auto_allocation": true,
        "auditor_summary": "Consistent organic comment depth and steady follower growth over 12 months."
      },
      "conflict_resolution": {
        "has_conflict": false,
        "conflict_type": "NONE",
        "conflicting_agents": [],
        "severity": "none",
        "resolution_action": "NO_ADJUSTMENT",
        "multiplier_applied": 1.0,
        "note": "All three agents agree: rising momentum, tight [P10, P90] spread, and verified trust."
      }
    },
    {
      "creator_id": "Creator_04",
      "niche": "Lifestyle",
      "tier": "Mid",
      "platform": "Instagram",
      "follower_band": "250K-400K",
      "fee_card": {
        "deliverable_type": "1x Reel + 2x Stories",
        "quoted_fee_inr": 195000,
        "fee_band_inr": [175000, 220000],
        "is_simulated": true,
        "simulation_source": "calibrated_tier_niche_rate_card_v1",
        "fee_disclosure": "Simulated benchmark fee card (not a live creator quote)"
      },
      "trend_scout": {
        "momentum_score": 89.0,
        "momentum_label": "Rising",
        "velocity_30d_pct": 48.2,
        "niche_saturation_index": 0.58,
        "signals": [
          "Sharp 30-day reach spike (+48.2%)",
          "High hashtag virality index"
        ]
      },
      "influencer_intel": {
        "expected_conversions": { "p10": 68, "p50": 165, "p90": 340 },
        "expected_revenue_inr": { "p10": 122400, "p50": 297000, "p90": 612000 },
        "expected_roi_multiple": { "p10": 0.63, "p50": 1.52, "p90": 3.14 },
        "expected_reach": { "p10": 51000, "p50": 115000, "p90": 240000 },
        "historical_campaigns_count": 4,
        "confidence_tier": "Low"
      },
      "campaign_auditor": {
        "trust_status": "CAUTION",
        "trust_score": 61.0,
        "fraud_risk_score": 0.39,
        "engagement_authenticity_ratio": 0.67,
        "anomaly_flags": ["sudden_follower_burst_7d", "low_comment_diversity"],
        "eligible_for_auto_allocation": true,
        "auditor_summary": "Recent 7-day spike shows elevated duplicate/pod-like comment patterns."
      },
      "conflict_resolution": {
        "has_conflict": true,
        "conflict_type": "HYPE_VS_TRUST",
        "conflicting_agents": ["trend_scout", "campaign_auditor"],
        "severity": "high",
        "resolution_action": "APPLY_CONSERVATIVE_P10",
        "multiplier_applied": 0.65,
        "note": "Trend Scout scored +48.2% velocity, but Campaign Auditor flagged pod-like comment bursts (trust 61.0). Optimizer applies a 0.65x trust haircut and shifts scoring weight toward P10 downside."
      }
    }
  ]
}
```

---

### 5.2 `web/data/eval_report.json` Contract (4 Mandatory Backtest Checks)

**The 4 Mandatory Check IDs (fixed enum):**
1. `interval_calibration`: Empirical coverage of `[P10, P90]` prediction intervals on out-of-sample backtest folds (target `0.72 <= coverage <= 0.88`, nominal `0.80`) and P50 Median Absolute Percentage Error (`mdape`) improvement over naive historical-mean baseline.
2. `optimizer_uplift_vs_baselines`: Out-of-sample realized ROI and P10 downside protection of the deterministic optimizer on `₹10,00,000` simulated/backtest portfolios vs. naive baselines (`equal_split`, `greedy_reach`, `unfiltered_momentum`).
3. `auditor_fraud_precision_recall`: Campaign Auditor detection precision/recall on held-out anomalous/synthetic-pod creator episodes, plus verification that `0` `FLAGGED` creators enter default auto-allocated portfolios.
4. `conflict_resolution_and_determinism`: Out-of-sample forecast regret reduction from conflict-resolution haircuts vs. unadjusted Trend+Intel blending, plus cross-runtime determinism parity (`Python optimizer_ref.py == JS optimizer.js` within `0` ₹ variance and `< 1e-6` utility diff).

#### JSON Schema (`eval_report.schema.json`)

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "SpendRightEvalReport",
  "type": "object",
  "required": [
    "schema_version",
    "generated_at",
    "overall_status",
    "passed_count",
    "total_checks",
    "backtest_window",
    "reproducibility_hash",
    "checks"
  ],
  "additionalProperties": false,
  "properties": {
    "schema_version": { "type": "string", "const": "1.0.0" },
    "generated_at": { "type": "string", "format": "date-time" },
    "overall_status": { "type": "string", "enum": ["PASS", "FAIL"] },
    "passed_count": { "type": "integer", "minimum": 0, "maximum": 4 },
    "total_checks": { "type": "integer", "const": 4 },
    "backtest_window": {
      "type": "object",
      "required": ["train_periods", "test_periods", "total_episodes"],
      "additionalProperties": false,
      "properties": {
        "train_periods": { "type": "string", "minLength": 3 },
        "test_periods": { "type": "string", "minLength": 3 },
        "total_episodes": { "type": "integer", "minimum": 1 }
      }
    },
    "reproducibility_hash": { "type": "string", "pattern": "^[a-f0-9]{64}$" },
    "checks": {
      "type": "array",
      "minItems": 4,
      "maxItems": 4,
      "items": {
        "type": "object",
        "required": [
          "check_id",
          "title",
          "plain_language_question",
          "status",
          "passed",
          "sample_size",
          "thresholds",
          "observed_metrics",
          "baseline_comparison",
          "summary"
        ],
        "additionalProperties": false,
        "properties": {
          "check_id": {
            "type": "string",
            "enum": [
              "interval_calibration",
              "optimizer_uplift_vs_baselines",
              "auditor_fraud_precision_recall",
              "conflict_resolution_and_determinism"
            ]
          },
          "title": { "type": "string", "minLength": 5 },
          "plain_language_question": { "type": "string", "minLength": 10 },
          "status": { "type": "string", "enum": ["PASS", "WARN", "FAIL"] },
          "passed": { "type": "boolean" },
          "sample_size": { "type": "integer", "minimum": 1 },
          "thresholds": {
            "type": "object",
            "additionalProperties": { "type": "number" }
          },
          "observed_metrics": {
            "type": "object",
            "additionalProperties": { "type": "number" }
          },
          "baseline_comparison": {
            "type": "object",
            "additionalProperties": { "type": "number" }
          },
          "summary": { "type": "string", "minLength": 10 }
        }
      }
    }
  }
}
```

#### Example `eval_report.json` Payload

```json
{
  "schema_version": "1.0.0",
  "generated_at": "2026-12-28T07:15:05Z",
  "overall_status": "PASS",
  "passed_count": 4,
  "total_checks": 4,
  "backtest_window": {
    "train_periods": "2025-Q1..2026-Q1",
    "test_periods": "2026-Q2..2026-Q3",
    "total_episodes": 240
  },
  "reproducibility_hash": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "checks": [
    {
      "check_id": "interval_calibration",
      "title": "Forecast Range [P10, P90] Calibration",
      "plain_language_question": "Do real campaign results actually land inside our conservative-to-upside range?",
      "status": "PASS",
      "passed": true,
      "sample_size": 240,
      "thresholds": {
        "min_coverage_p10_p90": 0.72,
        "max_coverage_p10_p90": 0.88,
        "max_p50_mdape": 0.25
      },
      "observed_metrics": {
        "empirical_coverage_p10_p90": 0.81,
        "p50_mdape": 0.16,
        "pinball_loss_mean": 11.4
      },
      "baseline_comparison": {
        "naive_mean_mdape": 0.34,
        "error_reduction_pct": 52.9
      },
      "summary": "81.0% of held-out campaign outcomes fell inside the [P10, P90] forecast band (target 80%)."
    },
    {
      "check_id": "optimizer_uplift_vs_baselines",
      "title": "Portfolio ROI & Downside Uplift vs. Naive Allocation",
      "plain_language_question": "Does SpendRight beat splitting money evenly or picking the biggest follower counts?",
      "status": "PASS",
      "passed": true,
      "sample_size": 60,
      "thresholds": {
        "min_roi_uplift_pct_vs_equal": 15.0,
        "min_p10_uplift_pct_vs_greedy": 10.0
      },
      "observed_metrics": {
        "spendright_realized_roi": 2.84,
        "spendright_p10_roi": 1.92
      },
      "baseline_comparison": {
        "equal_split_realized_roi": 2.11,
        "greedy_reach_p10_roi": 1.41,
        "roi_uplift_vs_equal_pct": 34.6,
        "p10_uplift_vs_greedy_pct": 36.2
      },
      "summary": "Achieved 34.6% higher realized ROI than equal-split and 36.2% stronger P10 downside floor than greedy reach."
    },
    {
      "check_id": "auditor_fraud_precision_recall",
      "title": "Campaign Auditor Fraud & Anomaly Filtering",
      "plain_language_question": "Does the auditor catch fake engagement before ₹10,00,000 gets allocated?",
      "status": "PASS",
      "passed": true,
      "sample_size": 240,
      "thresholds": {
        "min_precision": 0.85,
        "min_recall": 0.85,
        "max_flagged_leak_count": 0
      },
      "observed_metrics": {
        "precision": 0.92,
        "recall": 0.89,
        "flagged_leak_count": 0
      },
      "baseline_comparison": {
        "unfiltered_momentum_fraud_rate": 0.22
      },
      "summary": "Detected 89% of anomalous engagement episodes at 92% precision with 0 flagged creators leaked into default plans."
    },
    {
      "check_id": "conflict_resolution_and_determinism",
      "title": "Conflict Resolution Lift & Cross-Runtime Determinism",
      "plain_language_question": "When agents disagree, do conflict haircuts cut losses—and do Python and browser math match exactly?",
      "status": "PASS",
      "passed": true,
      "sample_size": 72,
      "thresholds": {
        "min_regret_reduction_pct": 12.0,
        "max_python_js_inr_diff": 0
      },
      "observed_metrics": {
        "overestimation_regret_reduction_pct": 28.4,
        "python_js_inr_diff": 0,
        "python_js_utility_diff": 0.0
      },
      "baseline_comparison": {
        "unadjusted_hype_regret_inr": 142000,
        "resolved_regret_inr": 101670
      },
      "summary": "Conflict haircuts reduced overestimation regret by 28.4% on disputed creators with 0 INR discrepancy between Python and JS."
    }
  ]
}
```

---

## 6. Non-Negotiable Rule: LLM Boundary & Deterministic Grounding

### Architectural Separation
```text
[Plain-Language Goal / Pushback]
        │
        ▼
(1) llm-bridge.js: parseGoalOrPushback()   ──▶ Validated GoalConstraints JSON (NO numbers computed)
        │
        ▼
(2) optimizer.js + creators.json           ──▶ Deterministic AllocationPlan JSON (ALL numbers live here)
        │
        ├──▶ renderer.js (KPIs, tables, [P10,P50,P90], fees, diff, eval_report) ──▶ DOM (100% deterministic)
        │
        └──▶ (3) llm-bridge.js: narratePlan() ──▶ Grounding check (verifyNarrativeGrounding) ──▶ Summary prose
```

### Strict Rules
1. **Parse Only**: The LLM receives the user's sentence + allowed enums (`niches`, `tiers`, `creator_ids`, `objective` modes) and emits a strict `GoalConstraints` object (`budget_inr`, `objective`, `risk_mode`, `included_creator_ids`, `excluded_creator_ids`, `required_niches`, `niche_min_share_pct`, `max_creators`, `min_creators`). If the user did not specify a budget, default is `1000000` (`₹10,00,000`).
2. **Deterministic Math Only**: `optimizer.js` (matching `optimizer_ref.py`) runs a deterministic 0-1 constrained selection over eligible creators from `creators.json`:
   - Excludes `FLAGGED` creators unless explicitly forced with a warning override (and even then surfaces an explicit audit warning).
   - Scores each creator deterministically:
     `effective_revenue = (w_p10 * p10 + w_p50 * p50 + w_p90 * p90) * conflict_resolution.multiplier_applied`
     where risk mode sets `(w_p10, w_p50, w_p90)`:
     - `conservative`: `(0.65, 0.30, 0.05)`
     - `balanced`: `(0.30, 0.55, 0.15)`
     - `growth`: `(0.15, 0.50, 0.35)`
   - Solves exact 0-1 knapsack in discrete `₹1,000` steps (since `₹10,00,000 / 1,000 = 1,000` capacity units, exact DP is `O(N * 1000)`—sub-millisecond in both Python and JS, 100% deterministic, zero floating-point solver nondeterminism!) with tie-breaking by higher `trust_score`, then lower `quoted_fee_inr`, then lexicographical `creator_id`.
   - Enforces user constraints (`included_creator_ids`, `excluded_creator_ids`, `required_niches`, `niche_min_share_pct`, `min_creators`, `max_creators`, `budget_inr`). If constraints are infeasible (e.g., required creators exceed ₹10,00,000), returns an explicit `INFEASIBLE` status with exact deterministic shortfall/conflict explanation—never hallucinates a compromise.
3. **Narrate Only + Post-Check**: `narratePlan()` receives the frozen `AllocationPlan` JSON and generates 2–4 plain-English sentences explaining *why* the plan fits the manager's goal and highlighting any `conflict_resolution.note`. Before rendering, `verifyNarrativeGrounding(text, allowedNumbers)` checks every numeric token in the LLM prose against the deterministic whitelist derived from `AllocationPlan`, `creators.json`, and `eval_report.json`. If any ungrounded number appears, `llm-bridge.js` falls back to the deterministic template narrator and logs a guardrail event.
4. **Zero-Key Fallback**: When no external LLM key/endpoint is active, `llm-bridge.js` executes deterministic intent parsing (regex + keyword/entity matcher for ₹ amounts, creator IDs, niches, risk keywords, drop/keep commands) and deterministic template narration—guaranteeing full functionality in CI and offline judging.

---

## 7. Commands

```bash
# 1. Setup Python 3.13 environment & dependencies
cd ml && uv sync --all-extras

# 2. Run offline ML pipeline & generate web/data/*.json
cd ml && uv run spendright-ml run --raw-dir ../data/raw --processed-dir ../data/processed --out-dir ../web/data

# 3. Run Python unit, schema, anonymization, and backtest tests
cd ml && uv run pytest ../tests/ml -v

# 4. Run JS optimizer parity, grounding guardrail, and web logic tests
node --test tests/web/*.test.js

# 5. Preview static Netlify web app locally
python -m http.server 4173 --directory web
```

---

## 8. Code Style & Testing Strategy

### Python (`ml/spendright_ml/`)
- Type hints on all public functions, dataclasses/TypedDicts for structured records, deterministic `random.Random(seed)` / `np.random.default_rng(seed)` everywhere.
- Example style:
```python
def compute_weighted_revenue(
    intel: QuantileTriple,
    multiplier: float,
    risk_mode: RiskMode,
) -> float:
    """Compute conflict-adjusted expected revenue deterministically."""
    w10, w50, w90 = RISK_WEIGHTS[risk_mode]
    blended = w10 * intel.p10 + w50 * intel.p50 + w90 * intel.p90
    return round(blended * multiplier, 2)
```

### Vanilla ES6+ JS (`web/js/`)
- Pure functions for `optimizer.js`, `llm-bridge.js`, and `exporter.js` so `node --test` tests them directly without DOM mocks, keeping `renderer.js` and `main.js` thin.
- Zero external runtime imports (`import ... from 'https://...'` or `node_modules` strictly prohibited in `web/`).

### Testing Strategy
- `tests/ml/`: Schema validation (`creators.json`, `eval_report.json`), PII/anonymization regex scan (`Creator_01..N`), quantile monotonicity (`p10 <= p50 <= p90`), `is_simulated` flag presence, all 4 backtest check invariants, deterministic repeatability.
- `tests/web/`: Golden-fixture cross-runtime parity (`optimizer.js` output === `optimizer_ref.py` output on 10+ constraint scenarios), `llm-bridge.js` numeric grounding rejection tests (mock LLM injecting fake numbers must be caught and blocked), plain-language pushback constraint transitions, infeasible budget handling, and plan approval/export integrity.

---

## 9. Boundaries

- **Always do:** Validate generated JSON against schemas; enforce `P10 <= P50 <= P90`; test Python/JS optimizer parity; flag simulated fee cards visibly in data and UI; keep `web/` zero-dependency.
- **Ask first:** Changing the 4 mandatory backtest check IDs, modifying `creators.json` / `eval_report.json` schemas, or adding any external frontend dependency or backend service.
- **Never do:** Let the LLM compute, alter, or invent numeric outputs; commit real creator PII or API keys; include `FLAGGED` creators in default auto-recommendations; introduce npm bundlers into `web/`.

---

## 10. Acceptance Criteria (Non-Technical Brand Manager E2E Flow)

From **one plain-language sentence** to an **approved ₹10,00,000 spending plan**:

- **AC-1 (Single-Sentence Goal Entry)**: On load, the brand manager sees a clean prompt box (plus 3 one-click realistic sample prompts) and enters one plain-language sentence, e.g., *"Allocate ₹10,00,000 across reliable Tech and Lifestyle creators to maximize safe conversions."* No ML terms, spreadsheets, or API setup required to start.
- **AC-2 (Transparent Constraint Interpretation)**: Within 1 click ("Build Spending Plan"), parsed constraints appear as clear plain-English badges (`Budget: ₹10,00,000`, `Goal: Safe / Balanced Conversions`, `Niches: Tech, Lifestyle`, `Fraud Filter: Block Flagged`), each editable or reversible.
- **AC-3 (Deterministic ₹10,00,000 Plan)**: The optimizer returns a creator roster whose `total_allocated_inr <= 10,00,000` (with utilization % and remaining reserve displayed), `0` `FLAGGED` creators, and aggregate `[P10, P50, P90]` expected conversions, revenue, and ROI range strictly matching `creators.json` + `optimizer.js`.
- **AC-4 (Card-Level Transparency & Disclosures)**: Every selected (and shortlisted/excluded) creator card displays:
  - Anonymized ID (`Creator_01..N`)
  - Fee in `₹` with a visible **`Simulated Fee Card`** badge + disclosure tooltip
  - Trend Scout momentum badge (`Rising` / `Steady` / `Cooling` / `Volatile`)
  - Influencer Intel `[P10, P50, P90]` shown in plain terms (*Conservative / Expected / Upside*)
  - Campaign Auditor trust badge (`VERIFIED` / `CAUTION` / `FLAGGED`)
  - Conflict-resolution banner/note whenever agents disagreed (explaining the exact multiplier/haircut applied).
- **AC-5 (Plain-Language Pushback & Diff)**: The brand manager can push back in plain English—e.g., *"Drop Creator_04, keep at least 30% for Beauty, and make it more conservative"*—and immediately see:
  - The updated deterministic plan within `₹10,00,000`
  - A clear **Before vs. After Diff** (`Added/Removed creators`, `Spend Δ`, `Conservative P10 Δ`, `Expected P50 Δ`)
  - Graceful, actionable error message if pushback creates an impossible budget constraint (e.g., required creators exceed `₹10,00,000`).
- **AC-6 (4-Check Backtest Proof Panel)**: Clicking *"Verify Track Record (4/4 Checks)"* opens the backtest report backed 100% by `web/data/eval_report.json`, displaying all 4 mandatory checks (`interval_calibration`, `optimizer_uplift_vs_baselines`, `auditor_fraud_precision_recall`, `conflict_resolution_and_determinism`) with Pass/Fail pills and plain-English explanations.
- **AC-7 (Strict Numeric Provenance)**: Automated tests confirm zero numbers in the UI or approved export originate from the LLM; every number traces strictly to `creators.json`, `eval_report.json`, `optimizer.js`, or the user's stated budget/constraints.
- **AC-8 (Plan Approval & Procurement Export)**: Clicking **"Approve ₹10,00,000 Spending Plan"** transitions the workspace to an `APPROVED` state with a unique plan summary, lock confirmation, and 1-click download of `spendright_approved_plan.json`, `spendright_approved_plan.csv`, or print-ready brief.
