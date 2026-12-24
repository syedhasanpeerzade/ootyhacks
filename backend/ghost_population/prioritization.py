"""Configurable ecological investigation priority scoring across (site, species) and site levels."""

from __future__ import annotations

import math
from collections import defaultdict
from typing import Any

from .data_cleaner import CleanedDatasetBundle
from .occupancy_model import DynamicOccupancyResult


DEFAULT_PRIORITY_WEIGHTS: dict[str, float] = {
    "occupancy_uncertainty": 0.25,
    "genuine_local_loss_prob": 0.25,
    "conservation_weight": 0.20,
    "habitat_degradation": 0.15,
    "detection_reliability_deficit": 0.15,
}


def _binary_entropy(p: float) -> float:
    p_c = min(max(p, 1e-6), 1.0 - 1e-6)
    return -(p_c * math.log2(p_c) + (1.0 - p_c) * math.log2(1.0 - p_c))


def compute_prioritization(
    cleaned: CleanedDatasetBundle,
    occ_result: DynamicOccupancyResult,
    classifier_result: dict[str, Any],
    weights: dict[str, float] | None = None,
) -> dict[str, Any]:
    """Score every (site, species) pair and aggregate scientific investigation priority per site."""
    if weights is not None:
        unknown_keys = sorted(set(weights.keys()) - set(DEFAULT_PRIORITY_WEIGHTS.keys()))
        if unknown_keys:
            raise ValueError(f"Unknown priority weight key(s): {unknown_keys}")
        for k, v in weights.items():
            fv = float(v)
            if not math.isfinite(fv) or fv < 0.0:
                raise ValueError(f"Weight '{k}' must be a finite non-negative number.")

    raw_weights = {**DEFAULT_PRIORITY_WEIGHTS, **(weights or {})}
    total_w = sum(float(v) for v in raw_weights.values())
    if total_w <= 0.0:
        raise ValueError("Total sum of priority weights must be greater than zero.")
    norm_weights = {k: round(float(v) / total_w, 6) for k, v in raw_weights.items()}

    pair_scores: list[dict[str, Any]] = []
    by_site: dict[str, list[dict[str, Any]]] = defaultdict(list)

    for diag in classifier_result["pair_diagnostics"]:
        sid = diag["site_id"]
        spid = diag["species_id"]
        traj = occ_result.pair_trajectories[(sid, spid)]
        w0 = traj["waves"]["W0"]
        w3 = traj["waves"]["W3"]

        # Factor 1: Occupancy uncertainty (CI width + Shannon entropy + uncertainty/ghost status boost)
        ci_norm = min(1.0, float(w3["ci_width"]) / 0.40)
        ent = _binary_entropy(float(w3["psi_t"]))
        f_uncertainty = min(1.0, 0.55 * ci_norm + 0.45 * ent)

        # Factor 2: Genuine local loss / acute ecological threat (declines + ghost/loss risk)
        f_loss = max(float(diag["genuine_loss_score"]), 0.65 * float(diag["ghost_score"]))

        # Factor 3: Species conservation weight (1..4 scaled cleanly, amplified when pair is flagged)
        cw_norm = min(1.0, max(0.0, float(diag["conservation_weight"]) / 4.0))
        flag_boost = 1.0 if diag["classification"] != "STABLE_POPULATION" else 0.35
        f_conservation = cw_norm * flag_boost

        # Factor 4: Habitat degradation (canopy loss + disturbance rise + fragmentation rise + current disturbance)
        canopy_loss = max(0.0, float(w0["canopy_fraction"]) - float(w3["canopy_fraction"]))
        disturb_rise = max(0.0, float(w3["disturbance_index"]) - float(w0["disturbance_index"]))
        frag_rise = max(0.0, float(w3["fragmentation"]) - float(w0["fragmentation"]))
        f_habitat = min(
            1.0,
            1.4 * canopy_loss + 1.2 * disturb_rise + 1.0 * frag_rise + 0.45 * float(w3["disturbance_index"]),
        )

        # Factor 5: Detection reliability deficit (low W3 detection prob or effort drop)
        effort_drop = max(0.0, 1.0 - min(1.0, float(diag["effort_ratio_w3_to_w0"])))
        f_det_deficit = min(1.0, 0.65 * (1.0 - float(w3["p_effective"])) + 0.35 * effort_drop)

        weighted_01 = (
            norm_weights["occupancy_uncertainty"] * f_uncertainty
            + norm_weights["genuine_local_loss_prob"] * f_loss
            + norm_weights["conservation_weight"] * f_conservation
            + norm_weights["habitat_degradation"] * f_habitat
            + norm_weights["detection_reliability_deficit"] * f_det_deficit
        )
        priority_score = round(100.0 * min(1.0, max(0.0, weighted_01)), 2)

        pair_rec = {
            "site_id": sid,
            "region": diag["region"],
            "split": diag["split"],
            "species_id": spid,
            "species_name": diag["species_name"],
            "guild": diag["guild"],
            "classification": diag["classification"],
            "priority_score": priority_score,
            "factor_scores": {
                "occupancy_uncertainty": round(f_uncertainty, 4),
                "genuine_local_loss_prob": round(f_loss, 4),
                "conservation_weight": round(f_conservation, 4),
                "habitat_degradation": round(f_habitat, 4),
                "detection_reliability_deficit": round(f_det_deficit, 4),
            },
            "psi_w0": diag["psi_w0"],
            "psi_w3": diag["psi_w3"],
            "ci_width": diag["ci_width"],
            "p_effective_w3": diag["p_effective_w3"],
            "explanation": diag["explanation"],
        }
        pair_scores.append(pair_rec)
        by_site[sid].append(pair_rec)

    pair_scores.sort(key=lambda r: r["priority_score"], reverse=True)

    # Aggregate each site's investigation priority score from its top flagged/high-priority species
    site_priorities: list[dict[str, Any]] = []
    for sid, site_meta in sorted(cleaned.sites.items()):
        sp_rows = sorted(by_site[sid], key=lambda r: r["priority_score"], reverse=True)
        top3 = sp_rows[:3]
        top3_mean = sum(r["priority_score"] for r in top3) / max(len(top3), 1)
        all_mean = sum(r["priority_score"] for r in sp_rows) / max(len(sp_rows), 1)

        ghost_c = sum(1 for r in sp_rows if r["classification"] == "POSSIBLE_GHOST_POPULATION")
        loss_c = sum(1 for r in sp_rows if r["classification"] == "POSSIBLE_GENUINE_LOCAL_LOSS")
        unc_c = sum(1 for r in sp_rows if r["classification"] == "DETECTION_UNCERTAINTY")

        # Site score reflects intensity of top threats plus breadth across monitored species
        flagged_bonus = min(15.0, 2.5 * ghost_c + 2.5 * loss_c + 1.5 * unc_c)
        site_score = round(min(100.0, 0.65 * top3_mean + 0.35 * all_mean + flagged_bonus), 2)
        audit_cost = float(site_meta["audit_cost"])
        hab0 = cleaned.habitat_by_wave[(sid, "W0")]
        hab3 = cleaned.habitat_by_wave[(sid, "W3")]

        site_priorities.append({
            "site_id": sid,
            "region": site_meta["region"],
            "split": site_meta["split"],
            "elevation_m": float(site_meta["elevation_m"]),
            "initial_isolation": float(site_meta["initial_isolation"]),
            "audit_cost": audit_cost,
            "site_priority_score": site_score,
            "efficiency_per_cost": round(site_score / max(audit_cost, 0.5), 3),
            "ghost_species_count": ghost_c,
            "genuine_loss_species_count": loss_c,
            "uncertainty_species_count": unc_c,
            "canopy_w0": float(hab0["canopy_fraction"]),
            "canopy_w3": float(hab3["canopy_fraction"]),
            "disturbance_w3": float(hab3["disturbance_index"]),
            "top_species_alerts": [
                {
                    "species_id": r["species_id"],
                    "species_name": r["species_name"],
                    "classification": r["classification"],
                    "priority_score": r["priority_score"],
                    "psi_w0": r["psi_w0"],
                    "psi_w3": r["psi_w3"],
                    "p_effective_w3": r["p_effective_w3"],
                }
                for r in top3
            ],
        })

    site_priorities.sort(key=lambda r: r["site_priority_score"], reverse=True)
    for rank, s in enumerate(site_priorities, start=1):
        s["priority_rank"] = rank

    return {
        "weights": norm_weights,
        "pair_priorities": pair_scores,
        "site_priorities": site_priorities,
    }
