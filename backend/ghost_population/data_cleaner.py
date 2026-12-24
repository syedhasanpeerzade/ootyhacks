"""In-memory cleaning, normalization, deduplication, and non-destructive imputation."""

from __future__ import annotations

import math
import statistics
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any

from .data_loader import RawDatasetBundle

MISSING_TOKENS = {"", "na", "null", "none", "nan", "n/a"}
VALID_WAVES = {"W0", "W1", "W2", "W3"}
VALID_REGIONS = {"NORTH", "CENTRAL", "SOUTH"}
VALID_MODALITIES = {"audio", "camera"}
VALID_FIRMWARES = {"F1", "F2"}
VALID_TOD = {"dawn", "day", "night"}


def _is_missing(val: Any) -> bool:
    if val is None:
        return True
    return str(val).strip().lower() in MISSING_TOKENS


def _norm_id(val: Any) -> str:
    return str(val or "").strip().upper()


def _parse_float(val: Any) -> tuple[float | None, bool]:
    """Parse float or percentage string. Returns (value, was_percentage)."""
    if _is_missing(val):
        return None, False
    s = str(val).strip()
    if s.endswith("%"):
        try:
            v = float(s[:-1].strip()) / 100.0
            return (v, True) if math.isfinite(v) else (None, False)
        except ValueError:
            return None, False
    try:
        v = float(s)
        return (v, False) if math.isfinite(v) else (None, False)
    except ValueError:
        return None, False


def _parse_binary(val: Any) -> int | None:
    if _is_missing(val):
        return None
    s = str(val).strip().lower()
    if s in {"1", "true", "yes", "y"}:
        return 1
    if s in {"0", "false", "no", "n"}:
        return 0
    try:
        f = float(s)
        if f in (0.0, 1.0):
            return int(f)
    except ValueError:
        pass
    return None


@dataclass
class CleanedDatasetBundle:
    """Cleaned, normalized in-memory tables plus comprehensive cleaning audit metrics."""

    sites: dict[str, dict[str, Any]]
    species: dict[str, dict[str, Any]]
    habitat_by_wave: dict[tuple[str, str], dict[str, Any]]
    surveys: dict[str, dict[str, Any]]
    detector_outputs: list[dict[str, Any]]
    reference_occupancy: dict[tuple[str, str, str], int]
    cal_sites: list[str]
    blind_sites: list[str]
    cleaning_stats: dict[str, Any] = field(default_factory=dict)


def clean_datasets(raw: RawDatasetBundle) -> CleanedDatasetBundle:
    """Normalize schemas, strip duplicates, flag sentinels, and keep missing/inactive effort explicit."""
    stats: dict[str, Any] = {
        "raw_row_counts": {k: len(v) for k, v in raw.tables.items()},
        "duplicates_removed": {},
        "conflicting_duplicates": {},
        "normalized_fields": {
            "waves_normalized": 0,
            "modalities_normalized": 0,
            "firmwares_normalized": 0,
            "times_of_day_normalized": 0,
            "percent_scores_converted": 0,
            "boolean_detections_normalized": 0,
        },
        "anomalies": {
            "habitat_out_of_range_sentinel": 0,
            "habitat_missing_imputed": 0,
            "survey_negative_active_minutes": 0,
            "survey_active_exceeds_scheduled": 0,
            "survey_zero_active_minutes": 0,
            "survey_missing_active_minutes": 0,
            "survey_index_out_of_range_sentinel": 0,
            "survey_index_missing_imputed": 0,
            "site_invalid_audit_cost": 0,
            "survey_non_positive_scheduled_minutes": 0,
            "detector_negative_or_gt1_score": 0,
            "detector_negative_event_count": 0,
            "detector_inactive_survey_rows": 0,
        },
        "orphan_joins_dropped": {"habitat": 0, "surveys": 0, "detector_outputs": 0, "reference_occupancy": 0},
    }

    # 1. Sites
    sites: dict[str, dict[str, Any]] = {}
    dup_sites = 0
    for row in raw.tables["sites"]:
        sid = _norm_id(row["site_id"])
        if not sid:
            continue
        if sid in sites:
            dup_sites += 1
            continue
        region = str(row["region"]).strip().upper()
        if region not in VALID_REGIONS:
            raise ValueError(f"Unknown region '{region}' for site {sid}")
        elev, _ = _parse_float(row["elevation_m"])
        can, _ = _parse_float(row["initial_canopy"])
        iso, _ = _parse_float(row["initial_isolation"])
        cost, _ = _parse_float(row["audit_cost"])
        cost_val = int(round(cost)) if cost is not None else 1
        if cost_val <= 0:
            stats["anomalies"]["site_invalid_audit_cost"] += 1
            cost_val = 1
        sites[sid] = {
            "site_id": sid,
            "region": region,
            "elevation_m": float(elev if elev is not None else 0.0),
            "initial_canopy": max(0.0, min(1.0, float(can if can is not None else 0.5))),
            "initial_isolation": max(0.0, min(1.0, float(iso if iso is not None else 0.5))),
            "audit_cost": cost_val,
            "split": "BLIND",  # Updated strictly from reference_occupancy.csv below
        }
    stats["duplicates_removed"]["sites"] = dup_sites

    # 2. Species
    species: dict[str, dict[str, Any]] = {}
    dup_species = 0
    for row in raw.tables["species"]:
        spid = _norm_id(row["species_id"])
        if not spid:
            continue
        if spid in species:
            dup_species += 1
            continue
        guild = str(row["guild"]).strip().lower()
        aud, _ = _parse_float(row["audio_suitability"])
        cam, _ = _parse_float(row["camera_suitability"])
        wt, _ = _parse_float(row["conservation_weight"])
        species[spid] = {
            "species_id": spid,
            "guild": guild,
            "display_name": f"{guild.replace('_', ' ').title()} ({spid})",
            "audio_suitability": float(aud if aud is not None else 0.5),
            "camera_suitability": float(cam if cam is not None else 0.5),
            "conservation_weight": int(round(wt if wt is not None else 1)),
        }
    stats["duplicates_removed"]["species"] = dup_species

    # 3. Reference occupancy (establishes official CAL vs BLIND split)
    ref_occ: dict[tuple[str, str, str], int] = {}
    dup_ref = 0
    conflict_ref = 0
    cal_site_set: set[str] = set()
    for row in raw.tables["reference_occupancy"]:
        sid = _norm_id(row["site_id"])
        spid = _norm_id(row["species_id"])
        raw_wave = str(row["wave"])
        wave = raw_wave.strip().upper()
        if raw_wave != wave:
            stats["normalized_fields"]["waves_normalized"] += 1
        if sid not in sites or spid not in species or wave not in VALID_WAVES:
            stats["orphan_joins_dropped"]["reference_occupancy"] += 1
            continue
        occ = _parse_binary(row["occupied"])
        if occ is None:
            continue
        key = (sid, spid, wave)
        if key in ref_occ:
            dup_ref += 1
            if ref_occ[key] != occ:
                conflict_ref += 1
            continue
        ref_occ[key] = occ
        cal_site_set.add(sid)

    stats["duplicates_removed"]["reference_occupancy"] = dup_ref
    stats["conflicting_duplicates"]["reference_occupancy"] = conflict_ref
    cal_sites = sorted(cal_site_set)
    blind_sites = sorted(sid for sid in sites if sid not in cal_site_set)
    for sid in cal_sites:
        sites[sid]["split"] = "CAL"

    # 4. Habitat by wave: deduplicate & validate [0, 1] range
    hab_grouped: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for row in raw.tables["habitat_by_wave"]:
        sid = _norm_id(row["site_id"])
        raw_wave = str(row["wave"])
        wave = raw_wave.strip().upper()
        if raw_wave != wave:
            stats["normalized_fields"]["waves_normalized"] += 1
        if sid not in sites or wave not in VALID_WAVES:
            stats["orphan_joins_dropped"]["habitat"] += 1
            continue
        parsed_rec: dict[str, Any] = {"site_id": sid, "wave": wave}
        for col in ("canopy_fraction", "fragmentation", "disturbance_index", "water_availability"):
            val, _ = _parse_float(row[col])
            if val is not None and (val < 0.0 or val > 1.0):
                stats["anomalies"]["habitat_out_of_range_sentinel"] += 1
                val = None
            parsed_rec[col] = val
        hab_grouped[(sid, wave)].append(parsed_rec)

    hab_by_wave: dict[tuple[str, str], dict[str, Any]] = {}
    hab_dups = 0
    hab_conflicts = 0
    for key, candidates in hab_grouped.items():
        if len(candidates) > 1:
            hab_dups += len(candidates) - 1
            sig_set = {tuple((c, r[c]) for c in ("canopy_fraction", "fragmentation", "disturbance_index", "water_availability")) for r in candidates}
            if len(sig_set) > 1:
                hab_conflicts += 1
        # Prefer row with fewest None fields
        best = max(
            candidates,
            key=lambda r: sum(r[c] is not None for c in ("canopy_fraction", "fragmentation", "disturbance_index", "water_availability")),
        )
        hab_by_wave[key] = dict(best)
    stats["duplicates_removed"]["habitat_by_wave"] = hab_dups
    stats["conflicting_duplicates"]["habitat_by_wave"] = hab_conflicts

    # Compute regional medians for habitat imputation fallback (using CAL+BLIND covariates only, never labels)
    reg_wave_vals: dict[tuple[str, str, str], list[float]] = defaultdict(list)
    for (sid, wave), rec in hab_by_wave.items():
        reg = sites[sid]["region"]
        for col in ("canopy_fraction", "fragmentation", "disturbance_index", "water_availability"):
            if rec[col] is not None:
                reg_wave_vals[(reg, wave, col)].append(rec[col])

    # Snapshot un-imputed habitat values so W0->W3 order never cascades across missing entries
    hab_snapshot = {k: dict(v) for k, v in hab_by_wave.items()}
    waves_seq = ["W0", "W1", "W2", "W3"]
    for sid, site_info in sites.items():
        reg = site_info["region"]
        for wave in waves_seq:
            rec = hab_by_wave.get((sid, wave))
            if rec is None:
                rec = {"site_id": sid, "wave": wave, "canopy_fraction": None, "fragmentation": None, "disturbance_index": None, "water_availability": None}
                hab_by_wave[(sid, wave)] = rec
            for col in ("canopy_fraction", "fragmentation", "disturbance_index", "water_availability"):
                if rec[col] is None:
                    # 1) Same-site adjacent wave interpolation from immutable pre-imputation snapshot
                    neighbors = [
                        hab_snapshot[(sid, nw)][col]
                        for nw in waves_seq
                        if (sid, nw) in hab_snapshot and hab_snapshot[(sid, nw)].get(col) is not None
                    ]
                    if neighbors:
                        rec[col] = float(sum(neighbors) / len(neighbors))
                    elif col == "canopy_fraction":
                        rec[col] = site_info["initial_canopy"]
                    else:
                        pool = reg_wave_vals.get((reg, wave, col), [])
                        rec[col] = float(statistics.median(pool)) if pool else 0.35
                    rec[f"{col}_imputed"] = True
                    stats["anomalies"]["habitat_missing_imputed"] += 1
                else:
                    rec[f"{col}_imputed"] = False

    # 5. Surveys: normalize categories, clean effort & indices, deduplicate
    surv_grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in raw.tables["surveys"]:
        survey_id = _norm_id(row["survey_id"])
        sid = _norm_id(row["site_id"])
        raw_wave = str(row["wave"])
        wave = raw_wave.strip().upper()
        if raw_wave != wave:
            stats["normalized_fields"]["waves_normalized"] += 1

        raw_mod = str(row["modality"])
        modality = raw_mod.strip().lower()
        if raw_mod != modality:
            stats["normalized_fields"]["modalities_normalized"] += 1

        raw_fw = str(row["firmware"])
        firmware = raw_fw.strip().upper()
        if raw_fw != firmware:
            stats["normalized_fields"]["firmwares_normalized"] += 1

        raw_tod = str(row["time_of_day"])
        tod = raw_tod.strip().lower()
        if raw_tod != tod:
            stats["normalized_fields"]["times_of_day_normalized"] += 1

        if sid not in sites or wave not in VALID_WAVES or modality not in VALID_MODALITIES:
            stats["orphan_joins_dropped"]["surveys"] += 1
            continue

        sched, _ = _parse_float(row["scheduled_minutes"])
        act, _ = _parse_float(row["active_minutes"])
        rep_num, _ = _parse_float(row["replicate"])

        if sched is not None and sched <= 0.0:
            stats["anomalies"]["survey_non_positive_scheduled_minutes"] += 1
            sched = None

        effort_valid = True
        if act is None:
            stats["anomalies"]["survey_missing_active_minutes"] += 1
            effort_valid = False
        elif act < 0:
            stats["anomalies"]["survey_negative_active_minutes"] += 1
            act = None
            effort_valid = False
        elif act == 0:
            stats["anomalies"]["survey_zero_active_minutes"] += 1
            effort_valid = False
        elif sched is not None and act > sched:
            stats["anomalies"]["survey_active_exceeds_scheduled"] += 1
            act = sched

        idx_clean: dict[str, float | None] = {}
        for idx_col in ("noise_index", "obstruction_index", "rain_index"):
            v, _ = _parse_float(row[idx_col])
            if v is not None and (v < 0.0 or v > 1.0):
                stats["anomalies"]["survey_index_out_of_range_sentinel"] += 1
                v = None
            idx_clean[idx_col] = v

        surv_grouped[survey_id].append(
            {
                "survey_id": survey_id,
                "site_id": sid,
                "region": sites[sid]["region"],
                "split": sites[sid]["split"],
                "wave": wave,
                "replicate": int(round(rep_num if rep_num is not None else 1)),
                "modality": modality,
                "scheduled_minutes": float(sched if sched is not None else 60.0),
                "active_minutes": float(act) if act is not None else None,
                "effort_valid": effort_valid,
                "noise_index": idx_clean["noise_index"],
                "obstruction_index": idx_clean["obstruction_index"],
                "rain_index": idx_clean["rain_index"],
                "firmware": firmware if firmware in VALID_FIRMWARES else "F1",
                "time_of_day": tod if tod in VALID_TOD else "day",
            }
        )

    surveys: dict[str, dict[str, Any]] = {}
    surv_dups = 0
    surv_conflicts = 0
    for survey_id, candidates in surv_grouped.items():
        if len(candidates) > 1:
            surv_dups += len(candidates) - 1
            sigs = {tuple(sorted((k, v) for k, v in c.items())) for c in candidates}
            if len(sigs) > 1:
                surv_conflicts += 1
        best_surv = max(
            candidates,
            key=lambda c: (1 if c["effort_valid"] else 0, sum(c[col] is not None for col in ("noise_index", "obstruction_index", "rain_index"))),
        )
        surveys[survey_id] = dict(best_surv)
    stats["duplicates_removed"]["surveys"] = surv_dups
    stats["conflicting_duplicates"]["surveys"] = surv_conflicts

    # Impute missing survey noise/obstruction/rain indices using region+wave+modality median
    idx_pools: dict[tuple[str, str, str, str], list[float]] = defaultdict(list)
    for s in surveys.values():
        for col in ("noise_index", "obstruction_index", "rain_index"):
            if s[col] is not None:
                idx_pools[(s["region"], s["wave"], s["modality"], col)].append(s[col])

    for s in surveys.values():
        for col in ("noise_index", "obstruction_index", "rain_index"):
            if s[col] is None:
                pool = idx_pools.get((s["region"], s["wave"], s["modality"], col), [])
                s[col] = float(statistics.median(pool)) if pool else 0.25
                s[f"{col}_imputed"] = True
                stats["anomalies"]["survey_index_missing_imputed"] += 1
            else:
                s[f"{col}_imputed"] = False

    # 6. Detector outputs: deduplicate, parse boolean/%, never turn inactive/missing effort into non-detections
    det_grouped: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for row in raw.tables["detector_outputs"]:
        survey_id = _norm_id(row["survey_id"])
        spid = _norm_id(row["species_id"])
        if survey_id not in surveys or spid not in species:
            stats["orphan_joins_dropped"]["detector_outputs"] += 1
            continue

        s_meta = surveys[survey_id]
        raw_rep = str(row["reported_detection"]).strip().lower()
        if raw_rep in {"true", "false"}:
            stats["normalized_fields"]["boolean_detections_normalized"] += 1
        rep_det = _parse_binary(row["reported_detection"])

        score, was_pct = _parse_float(row["model_score"])
        if was_pct:
            stats["normalized_fields"]["percent_scores_converted"] += 1
        if score is not None and (score < 0.0 or score > 1.0):
            stats["anomalies"]["detector_negative_or_gt1_score"] += 1
            score = None

        ev, _ = _parse_float(row["event_count"])
        if ev is not None and ev < 0:
            stats["anomalies"]["detector_negative_event_count"] += 1
            ev = None

        # CRITICAL: zero or missing active monitoring minutes CANNOT be treated as a biological non-detection
        valid_observation = bool(s_meta["effort_valid"] and rep_det is not None)
        if not s_meta["effort_valid"]:
            stats["anomalies"]["detector_inactive_survey_rows"] += 1
            rep_det = None

        det_grouped[(survey_id, spid)].append(
            {
                "survey_id": survey_id,
                "species_id": spid,
                "site_id": s_meta["site_id"],
                "region": s_meta["region"],
                "split": s_meta["split"],
                "wave": s_meta["wave"],
                "reported_detection": rep_det,
                "model_score": score,
                "event_count": int(round(ev)) if ev is not None else None,
                "valid_observation": valid_observation,
            }
        )

    detector_outputs: list[dict[str, Any]] = []
    det_dups = 0
    det_conflicts = 0
    for key, candidates in det_grouped.items():
        if len(candidates) > 1:
            det_dups += len(candidates) - 1
            sigs = {tuple(sorted((k, v) for k, v in c.items())) for c in candidates}
            if len(sigs) > 1:
                det_conflicts += 1
        best_det = max(
            candidates,
            key=lambda c: (1 if c["valid_observation"] else 0, 1 if c["model_score"] is not None else 0),
        )
        detector_outputs.append(best_det)
    stats["duplicates_removed"]["detector_outputs"] = det_dups
    stats["conflicting_duplicates"]["detector_outputs"] = det_conflicts

    return CleanedDatasetBundle(
        sites=sites,
        species=species,
        habitat_by_wave=hab_by_wave,
        surveys=surveys,
        detector_outputs=detector_outputs,
        reference_occupancy=ref_occ,
        cal_sites=cal_sites,
        blind_sites=blind_sites,
        cleaning_stats=stats,
    )
