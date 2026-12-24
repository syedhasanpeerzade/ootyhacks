"""Uncertainty quantification across occupancy credible intervals and detection reliability."""

from __future__ import annotations

import math
from collections import defaultdict
from typing import Any

from .data_cleaner import CleanedDatasetBundle
from .detection_model import DetectionModelArtifacts
from .occupancy_model import DynamicOccupancyResult


def _binary_entropy(p: float) -> float:
    p_c = min(max(p, 1e-6), 1.0 - 1e-6)
    return -(p_c * math.log2(p_c) + (1.0 - p_c) * math.log2(1.0 - p_c))


def compute_uncertainty_diagnostics(
    cleaned: CleanedDatasetBundle,
    det_artifacts: DetectionModelArtifacts,
    occ_result: DynamicOccupancyResult,
    classifier_result: dict[str, Any],
    top_n: int = 40,
) -> dict[str, Any]:
    """Compute cell-level posterior uncertainty, regional effort reliability, and top uncertain pairs."""
    diag_by_pair = {(d["site_id"], d["species_id"]): d for d in classifier_result["pair_diagnostics"]}

    uncertain_cells: list[dict[str, Any]] = []
    by_species: dict[str, list[dict[str, Any]]] = defaultdict(list)
    by_region: dict[str, list[dict[str, Any]]] = defaultdict(list)

    for (sid, spid), diag in diag_by_pair.items():
        w3 = occ_result.pair_trajectories[(sid, spid)]["waves"]["W3"]
        psi_w3 = float(w3["psi_t"])
        ci_w = float(w3["ci_width"])
        entropy = _binary_entropy(psi_w3)
        det_ci_w = float(w3["p_effective_high"]) - float(w3["p_effective_low"])
        det_deficit = 1.0 - float(w3["p_effective"])

        # Composite uncertainty index on [0, 1]
        comp_unc = min(
            1.0,
            0.42 * min(ci_w / 0.45, 1.0)
            + 0.28 * entropy
            + 0.18 * det_deficit
            + 0.12 * min(det_ci_w / 0.35, 1.0),
        )

        rec = {
            "site_id": sid,
            "region": diag["region"],
            "split": diag["split"],
            "species_id": spid,
            "species_name": diag["species_name"],
            "guild": diag["guild"],
            "wave": "W3",
            "psi_w3": psi_w3,
            "ci_low": float(w3["ci_low"]),
            "ci_high": float(w3["ci_high"]),
            "ci_width": round(ci_w, 4),
            "occupancy_entropy_bits": round(entropy, 4),
            "p_effective": float(w3["p_effective"]),
            "p_effective_ci_width": round(det_ci_w, 4),
            "valid_surveys": int(w3["valid_surveys"]),
            "total_active_minutes": int(w3["total_active_minutes"]),
            "classification": diag["classification"],
            "composite_uncertainty_score": round(comp_unc, 4),
        }
        uncertain_cells.append(rec)
        by_species[spid].append(rec)
        by_region[diag["region"]].append(rec)

    uncertain_cells.sort(key=lambda r: r["composite_uncertainty_score"], reverse=True)

    species_summary: list[dict[str, Any]] = []
    for spid, rows in sorted(by_species.items()):
        sp_meta = cleaned.species[spid]
        n = len(rows)
        ghost_n = sum(1 for r in rows if r["classification"] == "POSSIBLE_GHOST_POPULATION")
        loss_n = sum(1 for r in rows if r["classification"] == "POSSIBLE_GENUINE_LOCAL_LOSS")
        unc_n = sum(1 for r in rows if r["classification"] == "DETECTION_UNCERTAINTY")
        species_summary.append({
            "species_id": spid,
            "species_name": sp_meta["display_name"],
            "guild": sp_meta["guild"],
            "conservation_weight": int(sp_meta["conservation_weight"]),
            "audio_suitability": float(sp_meta["audio_suitability"]),
            "camera_suitability": float(sp_meta["camera_suitability"]),
            "mean_psi_w3": round(sum(r["psi_w3"] for r in rows) / n, 4),
            "mean_ci_width": round(sum(r["ci_width"] for r in rows) / n, 4),
            "mean_p_effective": round(sum(r["p_effective"] for r in rows) / n, 4),
            "mean_uncertainty_score": round(sum(r["composite_uncertainty_score"] for r in rows) / n, 4),
            "ghost_population_sites": ghost_n,
            "genuine_loss_sites": loss_n,
            "uncertain_sites": unc_n,
            "needs_verification_sites": ghost_n + loss_n + unc_n,
        })
    species_summary.sort(key=lambda r: r["mean_uncertainty_score"], reverse=True)

    regional_summary: list[dict[str, Any]] = []
    for reg in ("NORTH", "CENTRAL", "SOUTH"):
        rows = by_region.get(reg, [])
        n = max(len(rows), 1)
        regional_summary.append({
            "region": reg,
            "site_species_pairs": len(rows),
            "mean_psi_w3": round(sum(r["psi_w3"] for r in rows) / n, 4),
            "mean_ci_width": round(sum(r["ci_width"] for r in rows) / n, 4),
            "mean_p_effective": round(sum(r["p_effective"] for r in rows) / n, 4),
            "mean_active_minutes_w3": round(sum(r["total_active_minutes"] for r in rows) / n, 2),
            "mean_uncertainty_score": round(sum(r["composite_uncertainty_score"] for r in rows) / n, 4),
        })

    return {
        "uncertainty_definition": occ_result.model_parameters["uncertainty_method"],
        "cal_validation_summary": occ_result.validation_metrics,
        "detection_validation_summary": det_artifacts.validation_metrics,
        "high_uncertainty_pairs": uncertain_cells[:top_n],
        "species_uncertainty_summary": species_summary,
        "regional_uncertainty_summary": regional_summary,
    }
