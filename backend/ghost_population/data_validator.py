"""Schema, join integrity, CAL/BLIND split verification, and data-quality reporting."""

from __future__ import annotations

from collections import Counter
from typing import Any

from . import REGIONS, WAVES
from .data_cleaner import CleanedDatasetBundle


def validate_cleaned_datasets(cleaned: CleanedDatasetBundle) -> dict[str, Any]:
    """Validate cleaned Ghost Population tables and produce a structured data-quality report."""
    warnings: list[str] = []

    if len(cleaned.cal_sites) == 0:
        raise ValueError("Official CAL split could not be determined: reference_occupancy.csv yielded 0 sites.")
    if len(cleaned.blind_sites) == 0:
        raise ValueError("Official BLIND split could not be determined: 0 non-reference sites remain.")

    cal_set = set(cleaned.cal_sites)
    blind_set = set(cleaned.blind_sites)
    if cal_set & blind_set:
        raise ValueError("CAL and BLIND site sets overlap — data leakage violation!")

    # Verify all BLIND sites have zero reference occupancy rows
    blind_in_ref = sum(1 for (sid, _, _) in cleaned.reference_occupancy if sid in blind_set)
    if blind_in_ref > 0:
        raise ValueError(f"Found {blind_in_ref} BLIND site rows inside reference_occupancy!")

    cal_regions = Counter(cleaned.sites[sid]["region"] for sid in cleaned.cal_sites)
    blind_regions = Counter(cleaned.sites[sid]["region"] for sid in cleaned.blind_sites)

    valid_obs_count = sum(1 for d in cleaned.detector_outputs if d["valid_observation"])
    inactive_or_missing_obs = len(cleaned.detector_outputs) - valid_obs_count
    active_surveys = sum(1 for s in cleaned.surveys.values() if s["effort_valid"])
    inactive_surveys = len(cleaned.surveys) - active_surveys

    anomalies = cleaned.cleaning_stats.get("anomalies", {})
    dups = cleaned.cleaning_stats.get("duplicates_removed", {})
    norms = cleaned.cleaning_stats.get("normalized_fields", {})

    if sum(dups.values()) > 0:
        warnings.append(
            f"Removed {sum(dups.values())} duplicate rows across supplementary tables "
            f"(habitat: {dups.get('habitat_by_wave', 0)}, surveys: {dups.get('surveys', 0)}, detector_outputs: {dups.get('detector_outputs', 0)})."
        )
    if inactive_surveys > 0:
        warnings.append(
            f"Isolated {inactive_surveys} inactive/invalid-effort surveys ({inactive_or_missing_obs} detector rows) so zero monitoring minutes are never treated as biological absence."
        )
    if anomalies.get("habitat_out_of_range_sentinel", 0) > 0 or anomalies.get("survey_index_out_of_range_sentinel", 0) > 0:
        warnings.append(
            f"Replaced {anomalies.get('habitat_out_of_range_sentinel', 0)} out-of-range habitat values and "
            f"{anomalies.get('survey_index_out_of_range_sentinel', 0)} survey index sentinels using site/regional imputation."
        )
    if anomalies.get("detector_negative_or_gt1_score", 0) > 0 or anomalies.get("detector_negative_event_count", 0) > 0:
        warnings.append(
            f"Nullified {anomalies.get('detector_negative_or_gt1_score', 0)} invalid model scores and "
            f"{anomalies.get('detector_negative_event_count', 0)} negative event counts."
        )

    # Check survey coverage by region & wave
    effort_by_region_wave: dict[str, dict[str, dict[str, Any]]] = {}
    for region in REGIONS:
        effort_by_region_wave[region] = {}
        for wave in WAVES:
            wave_surveys = [s for s in cleaned.surveys.values() if s["region"] == region and s["wave"] == wave]
            valid_w = [s for s in wave_surveys if s["effort_valid"]]
            avg_act = sum(s["active_minutes"] for s in valid_w) / len(valid_w) if valid_w else 0.0
            effort_by_region_wave[region][wave] = {
                "total_surveys": len(wave_surveys),
                "valid_surveys": len(valid_w),
                "inactive_surveys": len(wave_surveys) - len(valid_w),
                "mean_active_minutes": round(avg_act, 2),
            }

    return {
        "valid": True,
        "split_policy": "Sites present in reference_occupancy.csv = CAL (labelled); remaining sites in sites.csv = BLIND (unlabelled inference only).",
        "totals": {
            "sites": len(cleaned.sites),
            "cal_sites": len(cleaned.cal_sites),
            "blind_sites": len(cleaned.blind_sites),
            "species": len(cleaned.species),
            "habitat_wave_records": len(cleaned.habitat_by_wave),
            "clean_surveys": len(cleaned.surveys),
            "active_surveys": active_surveys,
            "inactive_or_invalid_surveys": inactive_surveys,
            "clean_detector_rows": len(cleaned.detector_outputs),
            "valid_detector_observations": valid_obs_count,
            "masked_inactive_or_missing_observations": inactive_or_missing_obs,
            "cal_reference_occupancy_rows": len(cleaned.reference_occupancy),
        },
        "regions": {
            "cal_counts": dict(cal_regions),
            "blind_counts": dict(blind_regions),
        },
        "cleaning_summary": {
            "raw_row_counts": cleaned.cleaning_stats.get("raw_row_counts", {}),
            "duplicates_removed": dups,
            "conflicting_duplicates": cleaned.cleaning_stats.get("conflicting_duplicates", {}),
            "normalized_fields": norms,
            "anomalies": anomalies,
            "orphan_joins_dropped": cleaned.cleaning_stats.get("orphan_joins_dropped", {}),
        },
        "effort_by_region_wave": effort_by_region_wave,
        "warnings": warnings,
    }
