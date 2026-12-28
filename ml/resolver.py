"""Deterministic conflict resolution across Influencer Intel, Trend Scout, and Campaign Auditor."""

from __future__ import annotations


def resolve_creator_conflict(
    intel: dict[str, object],
    trend_scout: dict[str, object],
    campaign_auditor: dict[str, object],
    fee_card: dict[str, object],
) -> dict[str, object]:
    """Resolve inter-agent disagreements deterministically with explicit caps and plain-language notes."""
    momentum_label = str(trend_scout["momentum_label"])
    trust_status = str(campaign_auditor["trust_status"])
    roi_triple = intel["expected_roi_multiple"]  # type: ignore[index]
    lift_triple = intel["engagement_lift"]  # type: ignore[index]
    roi_p50 = float(roi_triple["p50"])  # type: ignore[index]
    lift_p50 = float(lift_triple["p50"])  # type: ignore[index]

    baseline_posts = int(fee_card["baseline_posts"])  # type: ignore[arg-type]
    full_fee = int(fee_card["quoted_fee_inr"])  # type: ignore[arg-type]
    is_intel_strong = roi_p50 >= 1.8 or lift_p50 >= 1.05

    # Case 1: Trend Scout is Rising & Intel is strong, but Campaign Auditor flagged Needs Review
    if momentum_label == "Rising" and is_intel_strong and trust_status == "Needs Review":
        recommended_posts = 1
        cap_pct = 50
        capped_fee = round((full_fee * 0.50) / 1000.0) * 1000
        return {
            "has_conflict": True,
            "conflict_type": "HYPE_VS_AUDIT_REVIEW",
            "conflicting_agents": ["trend_scout", "influencer_intel", "campaign_auditor"],
            "severity": "high",
            "resolution_action": "CAP_ALLOCATION_50_PCT",
            "allocation_cap_pct": cap_pct,
            "multiplier_applied": 0.50,
            "baseline_posts": baseline_posts,
            "recommended_posts": recommended_posts,
            "max_allowed_fee_inr": capped_fee,
            "uncertainty_note": (
                "Uncertainty widened: recent statistical spikes require a quick human check before "
                "committing full multi-post spend, so SpendRight shifts weight toward P10 downside."
            ),
            "tradeoff_explanation": (
                f"Trend Scout shows Rising momentum ({trend_scout['velocity_pct']:+.1f}%) and Influencer Intel "
                f"forecasts strong median ROI ({roi_p50:.2f}x), but Campaign Auditor marked 'Needs Review — "
                f"something to check, not an accusation'. Allocation is capped at 50% (1 test post instead of "
                f"{baseline_posts}) to test real conversion quality before scaling."
            ),
        }

    # Case 2: Campaign Auditor marked Needs Review without Rising momentum
    if trust_status == "Needs Review":
        recommended_posts = 1
        cap_pct = 50
        capped_fee = round((full_fee * 0.50) / 1000.0) * 1000
        return {
            "has_conflict": True,
            "conflict_type": "AUDIT_REVIEW_CAUTION",
            "conflicting_agents": ["influencer_intel", "campaign_auditor"],
            "severity": "medium",
            "resolution_action": "CAP_ALLOCATION_50_PCT",
            "allocation_cap_pct": cap_pct,
            "multiplier_applied": 0.45,
            "baseline_posts": baseline_posts,
            "recommended_posts": recommended_posts,
            "max_allowed_fee_inr": capped_fee,
            "uncertainty_note": (
                "Uncertainty widened: Campaign Auditor flagged an item to review before scaling spend."
            ),
            "tradeoff_explanation": (
                f"Campaign Auditor flagged 'Needs Review — something to check, not an accusation' while "
                f"momentum is {momentum_label}. SpendRight caps allocation at 50% (1 test post instead of "
                f"{baseline_posts}) with a conservative 0.45x scoring multiplier."
            ),
        }

    # Case 3: Trend Scout is Fading while historical Influencer Intel ROI remains strong
    if momentum_label == "Fading" and is_intel_strong:
        recommended_posts = max(1, baseline_posts - 1)
        cap_pct = 70
        capped_fee = round((full_fee * 0.70) / 1000.0) * 1000
        return {
            "has_conflict": True,
            "conflict_type": "FADING_MOMENTUM_VS_HISTORICAL_ROI",
            "conflicting_agents": ["trend_scout", "influencer_intel"],
            "severity": "low",
            "resolution_action": "REDUCE_PACKAGE_WEIGHT",
            "allocation_cap_pct": cap_pct,
            "multiplier_applied": 0.75,
            "baseline_posts": baseline_posts,
            "recommended_posts": recommended_posts,
            "max_allowed_fee_inr": capped_fee,
            "uncertainty_note": (
                "Moderate uncertainty: historical conversion efficiency is solid, but 4-week reach is cooling."
            ),
            "tradeoff_explanation": (
                f"Influencer Intel shows {roi_p50:.2f}x historical ROI, but Trend Scout detects Fading 4-week "
                f"momentum ({trend_scout['velocity_pct']:+.1f}%). Weight is trimmed to 75% ({recommended_posts} "
                f"posts instead of {baseline_posts})."
            ),
        }

    # Case 4: Full consensus
    return {
        "has_conflict": False,
        "conflict_type": "NONE",
        "conflicting_agents": [],
        "severity": "none",
        "resolution_action": "NO_ADJUSTMENT",
        "allocation_cap_pct": 100,
        "multiplier_applied": 1.0,
        "baseline_posts": baseline_posts,
        "recommended_posts": baseline_posts,
        "max_allowed_fee_inr": full_fee,
        "uncertainty_note": "Standard 80% [P10, P90] band; all three agents are aligned.",
        "tradeoff_explanation": (
            f"All agents agree: {momentum_label} momentum, {roi_p50:.2f}x median ROI forecast, and "
            f"Verified audit status. Eligible for full {baseline_posts}-post allocation."
        ),
    }


def solve_deterministic_budget(
    creators: list[dict[str, object]],
    budget_inr: int = 1_000_000,
    risk_mode: str = "balanced",
) -> dict[str, object]:
    """Solve exact 1,000-INR-step 0-1 knapsack over conflict-resolved creator slots."""
    weights_map: dict[str, tuple[float, float, float]] = {
        "conservative": (0.65, 0.30, 0.05),
        "balanced": (0.30, 0.55, 0.15),
        "growth": (0.15, 0.50, 0.35),
    }
    w10, w50, w90 = weights_map.get(risk_mode, weights_map["balanced"])
    unit = 1000
    capacity = max(0, budget_inr // unit)

    candidates: list[dict[str, object]] = []
    for c in creators:
        intel = c["influencer_intel"]  # type: ignore[index]
        res = c["conflict_resolution"]  # type: ignore[index]
        rev = intel["expected_revenue_inr"]  # type: ignore[index]
        baseline_posts = max(1, int(res["baseline_posts"]))  # type: ignore[index]
        rec_posts = max(1, int(res["recommended_posts"]))  # type: ignore[index]
        scale = rec_posts / baseline_posts
        fee_inr = int(res["max_allowed_fee_inr"])  # type: ignore[index]
        cost_units = max(1, (fee_inr + unit - 1) // unit)
        if cost_units > capacity:
            continue

        mult = float(res["multiplier_applied"])  # type: ignore[index]
        blended_rev = (w10 * float(rev["p10"]) + w50 * float(rev["p50"]) + w90 * float(rev["p90"])) * scale
        utility = round(blended_rev * mult)
        candidates.append(
            {
                "creator_id": str(c["creator_id"]),
                "cost_units": cost_units,
                "fee_inr": fee_inr,
                "recommended_posts": rec_posts,
                "scale": scale,
                "utility": utility,
            }
        )

    # Deterministic sort by creator_id before DP
    candidates.sort(key=lambda item: str(item["creator_id"]))
    total_cost_units = sum(int(item["cost_units"]) for item in candidates)  # type: ignore[arg-type]
    if total_cost_units <= capacity:
        selected = list(candidates)
    else:
        n = len(candidates)
        dp = [0] * (capacity + 1)
        keep: list[list[bool]] = [[False] * (capacity + 1) for _ in range(n)]

        for i, item in enumerate(candidates):
            cost = int(item["cost_units"])  # type: ignore[arg-type]
            val = int(item["utility"])  # type: ignore[arg-type]
            for cap in range(capacity, cost - 1, -1):
                cand_val = dp[cap - cost] + val
                if cand_val > dp[cap]:
                    dp[cap] = cand_val
                    keep[i][cap] = True

        selected = []
        rem = capacity
        for i in range(n - 1, -1, -1):
            if keep[i][rem]:
                item = candidates[i]
                selected.append(item)
                rem -= int(item["cost_units"])  # type: ignore[arg-type]

        selected.reverse()
    total_allocated = sum(int(item["fee_inr"]) for item in selected)  # type: ignore[arg-type]
    return {
        "budget_inr": budget_inr,
        "total_allocated_inr": total_allocated,
        "remaining_inr": budget_inr - total_allocated,
        "selected": selected,
    }
