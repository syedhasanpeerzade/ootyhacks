"""Ghost Population classification engine separating ghost populations, genuine losses, and uncertainty."""

from __future__ import annotations

from collections import Counter
from typing import Any

from . import WAVES
from .data_cleaner import CleanedDatasetBundle
from .detection_model import DetectionModelArtifacts
from .occupancy_model import DynamicOccupancyResult


DEFAULT_CLASSIFIER_THRESHOLDS: dict[str, float] = {
    "ghost_psi_min": 0.45,
    "ghost_eff_det_max": 0.72,
    "ghost_effort_drop_ratio": 0.78,
    "loss_delta_min": 0.14,
    "loss_psi_max": 0.52,
    "uncertainty_ci_min": 0.36,
    "uncertainty_det_min": 0.32,
}


def _classify_wave_state(
    *,
    sid: str,
    region: str,
    sp_info: dict[str, Any],
    wave_label: str,
    psi_w0: float,
    psi_cur: float,
    psi_prev: float,
    ci_low: float,
    ci_high: float,
    ci_width: float,
    p_w0: float,
    p_cur: float,
    effort_ratio: float,
    eff_w0: float,
    eff_cur: float,
    obs_w0: int,
    obs_cur: int,
    recent_obs_sum: int,
    valid_surveys: int,
    mean_ext: float,
    canopy_drop: float,
    disturb_rise: float,
    th: dict[str, float],
) -> tuple[str, str, str]:
    """Unified classification rule engine shared identically by W3 diagnostics and per-wave labels."""
    psi_drop_total = psi_w0 - psi_cur
    psi_drop_recent = psi_prev - psi_cur
    p_drop = p_w0 - p_cur

    if valid_surveys == 0 or (
        ci_width >= th["uncertainty_ci_min"]
        or (p_cur < th["uncertainty_det_min"] and 0.25 <= psi_cur <= 0.68 and obs_cur == 0)
    ):
        reasons = []
        if valid_surveys == 0:
            reasons.append(f"zero valid active monitoring surveys recorded in {wave_label}")
        if ci_width >= th["uncertainty_ci_min"]:
            reasons.append(f"wide 95% credible interval (width={ci_width:.2f}, [{ci_low:.2f}, {ci_high:.2f}])")
        if p_cur < th["uncertainty_det_min"]:
            reasons.append(f"severely reduced effective detection probability p_eff={p_cur:.2f}")
        explanation = (
            f"Inconclusive evidence for {sp_info['display_name']} at {sid} ({region}): "
            + "; ".join(reasons)
            + ". Absence of detections cannot reliably confirm local disappearance."
        )
        action = (
            f"Conduct targeted re-survey for {sp_info['display_name']} at {sid} using high-suitability modality "
            f"({'audio' if sp_info['audio_suitability'] >= sp_info['camera_suitability'] else 'camera'}) under low-noise conditions."
        )
        return "DETECTION_UNCERTAINTY", explanation, action

    if (psi_drop_total >= th["loss_delta_min"] or psi_drop_recent >= th["loss_delta_min"]) and psi_cur < th["loss_psi_max"]:
        reasons = [
            f"estimated occupancy declined from {psi_w0:.2f} (W0) to {psi_cur:.2f} ({wave_label})",
            f"mean transition extinction prob={mean_ext:.2f}",
        ]
        if canopy_drop > 0.04 or disturb_rise > 0.04:
            reasons.append(
                f"habitat degradation detected (canopy {canopy_drop:+.2f}, disturbance {disturb_rise:+.2f})"
            )
        explanation = (
            f"Occupancy model indicates genuine local decline for {sp_info['display_name']} at {sid}: "
            + "; ".join(reasons)
            + "."
        )
        action = (
            f"Prioritize ecological field audit at {sid} ({region}) to verify habitat stress "
            f"and local population persistence of {sp_info['display_name']}."
        )
        return "POSSIBLE_GENUINE_LOCAL_LOSS", explanation, action

    # Ghost population: latent occupancy remains meaningful, but detections are absent/sparse AND
    # either detection efficiency is degraded (p_eff <= threshold / sharp drop) or monitoring effort dropped sharply.
    ghost_masking_condition = psi_cur >= th["ghost_psi_min"] and (
        (
            obs_cur == 0
            and (
                p_cur <= th["ghost_eff_det_max"]
                or effort_ratio <= th["ghost_effort_drop_ratio"]
                or p_drop >= 0.08
            )
        )
        or (
            obs_cur <= 1
            and recent_obs_sum <= 1
            and (p_cur <= th["ghost_eff_det_max"] or effort_ratio <= th["ghost_effort_drop_ratio"])
        )
    )
    if ghost_masking_condition:
        reasons = [
            f"estimated occupancy remains elevated (psi_{wave_label}={psi_cur:.2f}, 95% CI [{ci_low:.2f}, {ci_high:.2f}])",
            f"while {wave_label} observed detections dropped to {obs_cur} (W0={obs_w0})",
            f"active effort ratio {wave_label}/W0={effort_ratio:.2f} ({int(eff_cur)} vs {int(eff_w0)} min) and p_eff={p_cur:.2f}",
        ]
        explanation = (
            f"Suspected Ghost Population for {sp_info['display_name']} at {sid} ({region}): "
            + "; ".join(reasons)
            + ". Apparent decline is consistent with reduced detectability rather than biological extinction."
        )
        action = (
            f"Verify sensor deployment, firmware configuration, and acoustic/camera masking at {sid}; "
            f"schedule restorative monitoring for {sp_info['display_name']}."
        )
        return "POSSIBLE_GHOST_POPULATION", explanation, action

    trend_word = "increasing" if psi_cur - psi_w0 >= 0.08 else ("persistent" if psi_cur >= 0.5 else "consistently low")
    explanation = (
        f"{sp_info['display_name']} at {sid} shows a {trend_word} occupancy trajectory "
        f"(psi W0={psi_w0:.2f} -> {wave_label}={psi_cur:.2f}, p_eff={p_cur:.2f}, obs={obs_cur}) "
        f"without acute unexplained detection divergence."
    )
    action = f"Maintain routine standardized monitoring schedule at {sid}."
    return "STABLE_POPULATION", explanation, action


def classify_ghost_populations(
    cleaned: CleanedDatasetBundle,
    det_artifacts: DetectionModelArtifacts,
    occ_result: DynamicOccupancyResult,
    thresholds: dict[str, float] | None = None,
) -> dict[str, Any]:
    """Classify each (site, species) at W3 and track identical unified rules across all 4 waves."""
    del det_artifacts  # Predictions already merged cleanly inside occ_result.pair_trajectories
    th = {**DEFAULT_CLASSIFIER_THRESHOLDS, **(thresholds or {})}
    wave_classifications: dict[tuple[str, str, str], dict[str, Any]] = {}
    pair_diagnostics: list[dict[str, Any]] = []
    class_counts = Counter()

    all_pairs = sorted(occ_result.pair_trajectories.keys())

    for sid, spid in all_pairs:
        traj = occ_result.pair_trajectories[(sid, spid)]
        w0 = traj["waves"]["W0"]
        w1 = traj["waves"]["W1"]
        w2 = traj["waves"]["W2"]
        w3 = traj["waves"]["W3"]

        sp_info = cleaned.species[spid]
        site_info = cleaned.sites[sid]

        eff_w0_raw = float(w0["total_active_minutes"])
        eff_w0_safe = eff_w0_raw if eff_w0_raw > 0 else 1.0
        eff_w3 = float(w3["total_active_minutes"])
        effort_ratio = (eff_w3 / eff_w0_safe) if eff_w0_raw > 0 else 1.0

        p_w0 = float(w0["p_effective"])
        p_w3 = float(w3["p_effective"])
        obs_w0 = int(w0["observed_detections"])
        obs_w3 = int(w3["observed_detections"])

        psi_w0 = float(w0["psi_t"])
        psi_w2 = float(w2["psi_t"])
        psi_w3 = float(w3["psi_t"])
        ci_w3 = float(w3["ci_width"])

        canopy_drop = float(w0["canopy_fraction"]) - float(w3["canopy_fraction"])
        disturb_rise = float(w3["disturbance_index"]) - float(w0["disturbance_index"])
        ext_vals = [
            float(w["extinction_prob_next"])
            for w in (w0, w1, w2)
            if w["extinction_prob_next"] is not None
        ]
        mean_ext = sum(ext_vals) / len(ext_vals) if ext_vals else 0.0

        # Unified wave classification across W0..W3 so W3 always matches pair_diagnostics identically
        for w_idx, w in enumerate(WAVES):
            w_rec = traj["waves"][w]
            w_prev = traj["waves"][WAVES[w_idx - 1]] if w_idx > 0 else w0
            eff_cur = float(w_rec["total_active_minutes"])
            eff_ratio_cur = (eff_cur / eff_w0_safe) if eff_w0_raw > 0 else 1.0
            recent_obs = (int(w_prev["observed_detections"]) + int(w_rec["observed_detections"])) if w_idx > 0 else int(w_rec["observed_detections"])
            w_class, w_exp, w_act = _classify_wave_state(
                sid=sid,
                region=site_info["region"],
                sp_info=sp_info,
                wave_label=w,
                psi_w0=psi_w0,
                psi_cur=float(w_rec["psi_t"]),
                psi_prev=float(w_prev["psi_t"]),
                ci_low=float(w_rec["ci_low"]),
                ci_high=float(w_rec["ci_high"]),
                ci_width=float(w_rec["ci_width"]),
                p_w0=p_w0,
                p_cur=float(w_rec["p_effective"]),
                effort_ratio=eff_ratio_cur,
                eff_w0=eff_w0_raw,
                eff_cur=eff_cur,
                obs_w0=obs_w0,
                obs_cur=int(w_rec["observed_detections"]),
                recent_obs_sum=recent_obs,
                valid_surveys=int(w_rec["valid_surveys"]),
                mean_ext=mean_ext,
                canopy_drop=float(w0["canopy_fraction"]) - float(w_rec["canopy_fraction"]),
                disturb_rise=float(w_rec["disturbance_index"]) - float(w0["disturbance_index"]),
                th=th,
            )
            wave_classifications[(sid, spid, w)] = {
                **w_rec,
                "classification": w_class,
                "explanation": w_exp,
                "recommended_action": w_act,
            }

        w3_entry = wave_classifications[(sid, spid, "W3")]
        classification = w3_entry["classification"]
        explanation = w3_entry["explanation"]
        action = w3_entry["recommended_action"]

        ghost_score = 0.0
        if psi_w3 >= th["ghost_psi_min"]:
            det_drop_component = max(0.0, (th["ghost_eff_det_max"] - p_w3) / max(th["ghost_eff_det_max"], 0.1))
            effort_component = max(0.0, 1.0 - min(effort_ratio, 1.0))
            obs_scarcity = 1.0 if obs_w3 == 0 else (0.55 if obs_w3 == 1 else 0.1)
            ghost_score = min(
                1.0,
                0.40 * psi_w3 + 0.30 * det_drop_component + 0.18 * effort_component + 0.12 * obs_scarcity,
            )

        psi_drop_total = psi_w0 - psi_w3
        psi_drop_recent = psi_w2 - psi_w3
        loss_score = min(
            1.0,
            max(
                0.0,
                2.2 * max(psi_drop_total, psi_drop_recent)
                + 0.65 * max(0.0, mean_ext - 0.12)
                + 0.4 * max(0.0, canopy_drop + disturb_rise),
            ),
        )

        class_counts[classification] += 1
        pair_diagnostics.append({
            "site_id": sid,
            "region": site_info["region"],
            "split": site_info["split"],
            "species_id": spid,
            "species_name": sp_info["display_name"],
            "guild": sp_info["guild"],
            "conservation_weight": int(sp_info["conservation_weight"]),
            "wave": "W3",
            "psi_w0": round(psi_w0, 4),
            "psi_w1": round(float(w1["psi_t"]), 4),
            "psi_w2": round(psi_w2, 4),
            "psi_w3": round(psi_w3, 4),
            "psi_delta_w0_to_w3": round(psi_w3 - psi_w0, 4),
            "ci_low": w3["ci_low"],
            "ci_high": w3["ci_high"],
            "ci_width": round(ci_w3, 4),
            "p_effective_w0": round(p_w0, 4),
            "p_effective_w3": round(p_w3, 4),
            "p_effective_delta": round(p_w3 - p_w0, 4),
            "effort_minutes_w0": int(w0["total_active_minutes"]),
            "effort_minutes_w3": int(w3["total_active_minutes"]),
            "effort_ratio_w3_to_w0": round(effort_ratio, 3),
            "observed_detections_w0": obs_w0,
            "observed_detections_w3": obs_w3,
            "naive_detected_w0": int(w0["naive_detected"]),
            "naive_detected_w3": int(w3["naive_detected"]),
            "extinction_prob_mean": round(mean_ext, 4),
            "canopy_change_w0_to_w3": round(-canopy_drop, 4),
            "disturbance_change_w0_to_w3": round(disturb_rise, 4),
            "ghost_score": round(ghost_score, 4),
            "genuine_loss_score": round(loss_score, 4),
            "classification": classification,
            "explanation": explanation,
            "recommended_action": action,
        })

    # CAL reference validation of classifier labels (strictly on CAL sites; zero BLIND access)
    cal_eval = {
        "possible_ghost_true_occupied_w3": 0,
        "possible_ghost_total": 0,
        "possible_loss_true_extinct_or_absent_w3": 0,
        "possible_loss_total": 0,
    }
    for d in pair_diagnostics:
        if d["split"] != "CAL":
            continue
        z_w3 = cleaned.reference_occupancy.get((d["site_id"], d["species_id"], "W3"))
        if z_w3 is None:
            continue
        if d["classification"] == "POSSIBLE_GHOST_POPULATION":
            cal_eval["possible_ghost_total"] += 1
            if z_w3 == 1:
                cal_eval["possible_ghost_true_occupied_w3"] += 1
        elif d["classification"] == "POSSIBLE_GENUINE_LOCAL_LOSS":
            cal_eval["possible_loss_total"] += 1
            if z_w3 == 0:
                cal_eval["possible_loss_true_extinct_or_absent_w3"] += 1

    cal_eval["ghost_precision_w3_occupied"] = (
        round(cal_eval["possible_ghost_true_occupied_w3"] / cal_eval["possible_ghost_total"], 4)
        if cal_eval["possible_ghost_total"] > 0
        else None
    )
    cal_eval["loss_precision_w3_absent"] = (
        round(cal_eval["possible_loss_true_extinct_or_absent_w3"] / cal_eval["possible_loss_total"], 4)
        if cal_eval["possible_loss_total"] > 0
        else None
    )

    return {
        "thresholds": th,
        "summary_counts": {
            "POSSIBLE_GHOST_POPULATION": class_counts.get("POSSIBLE_GHOST_POPULATION", 0),
            "POSSIBLE_GENUINE_LOCAL_LOSS": class_counts.get("POSSIBLE_GENUINE_LOCAL_LOSS", 0),
            "DETECTION_UNCERTAINTY": class_counts.get("DETECTION_UNCERTAINTY", 0),
            "STABLE_POPULATION": class_counts.get("STABLE_POPULATION", 0),
            "total_pairs": len(pair_diagnostics),
        },
        "cal_transition_validation": cal_eval,
        "pair_diagnostics": pair_diagnostics,
        "wave_classifications": wave_classifications,
    }
