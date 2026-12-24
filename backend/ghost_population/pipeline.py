"""Thread-safe pipeline orchestrator, query API helpers, and atomic artifact persistence."""

from __future__ import annotations

import copy
import json
import os
import shutil
import tempfile
import threading
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import ARTIFACTS_DIR, DATASETS_DIR, WAVES
from .data_cleaner import CleanedDatasetBundle, clean_datasets
from .data_loader import EXPECTED_FILES, RawDatasetBundle, load_raw_datasets
from .data_validator import validate_cleaned_datasets
from .detection_model import DetectionModelArtifacts, fit_and_predict_detection_model
from .field_optimizer import optimize_field_sites
from .ghost_classifier import DEFAULT_CLASSIFIER_THRESHOLDS, classify_ghost_populations
from .occupancy_model import DynamicOccupancyResult, run_dynamic_occupancy_model
from .prioritization import compute_prioritization
from .uncertainty import compute_uncertainty_diagnostics


class GhostPopulationPipeline:
    """Offline statistical & ML pipeline managing the Ghost Population module cleanly."""

    def __init__(self, dataset_dir: Path | None = None, artifacts_dir: Path | None = None) -> None:
        self._lock = threading.RLock()
        self._base_dataset_dir = Path(dataset_dir or DATASETS_DIR)
        self.dataset_dir = self._base_dataset_dir
        self.artifacts_dir = Path(artifacts_dir or ARTIFACTS_DIR)
        self._active_stage_dir: Path | None = None

        self.raw: RawDatasetBundle | None = None
        self.cleaned: CleanedDatasetBundle | None = None
        self.validation_report: dict[str, Any] | None = None
        self.detection: DetectionModelArtifacts | None = None
        self.occupancy: DynamicOccupancyResult | None = None
        self.classification: dict[str, Any] | None = None
        self.uncertainty: dict[str, Any] | None = None
        self.prioritization: dict[str, Any] | None = None
        self.optimization: dict[str, Any] | None = None
        self.last_run_at: str | None = None
        self.run_config: dict[str, Any] = {}

    def _clear_derived_models_unlocked(self) -> None:
        self.detection = None
        self.occupancy = None
        self.classification = None
        self.uncertainty = None
        self.prioritization = None
        self.optimization = None
        self.last_run_at = None
        self.run_config = {}

    def ensure_initialized(self) -> None:
        """Lazily execute the full pipeline inside lock so concurrent readers stay consistent."""
        with self._lock:
            if self.occupancy is None:
                self.run_pipeline()

    def import_datasets(
        self,
        dataset_dir: Path | None = None,
        uploaded_csv_bytes: dict[str, bytes] | None = None,
    ) -> dict[str, Any]:
        """Atomically stage uploaded CSVs (or reset to base dir), validate, and clear stale model state."""
        with self._lock:
            if uploaded_csv_bytes:
                self.artifacts_dir.mkdir(parents=True, exist_ok=True)
                staged_dir = Path(tempfile.mkdtemp(prefix="stage_", dir=str(self.artifacts_dir)))
                try:
                    for tbl_name in EXPECTED_FILES:
                        fname = f"{tbl_name}.csv"
                        if fname in uploaded_csv_bytes:
                            (staged_dir / fname).write_bytes(uploaded_csv_bytes[fname])
                        else:
                            src = self._base_dataset_dir / fname
                            if src.exists():
                                shutil.copy2(src, staged_dir / fname)
                    raw = load_raw_datasets(staged_dir)
                    cleaned = clean_datasets(raw)
                    report = validate_cleaned_datasets(cleaned)
                except Exception:
                    shutil.rmtree(staged_dir, ignore_errors=True)
                    raise

                # Replace prior temporary stage cleanly only after full validation passes
                if self._active_stage_dir is not None and self._active_stage_dir.exists():
                    shutil.rmtree(self._active_stage_dir, ignore_errors=True)
                self._active_stage_dir = staged_dir
                target_dir = staged_dir
            else:
                target_dir = Path(dataset_dir or self._base_dataset_dir)
                raw = load_raw_datasets(target_dir)
                cleaned = clean_datasets(raw)
                report = validate_cleaned_datasets(cleaned)

            self.dataset_dir = target_dir
            self.raw = raw
            self.cleaned = cleaned
            self.validation_report = report
            # Prevent stale pre-import model predictions or priority keys from leaking
            self._clear_derived_models_unlocked()

            return copy.deepcopy({
                "dataset_dir": str(target_dir),
                "imported_at": datetime.now(timezone.utc).isoformat(),
                "summary": {
                    "sites_total": len(cleaned.sites),
                    "cal_sites": len(cleaned.cal_sites),
                    "blind_sites": len(cleaned.blind_sites),
                    "species_count": len(cleaned.species),
                    "unique_surveys": len(cleaned.surveys),
                    "unique_detector_outputs": len(cleaned.detector_outputs),
                    "reference_occupancy_rows": len(cleaned.reference_occupancy),
                },
                "data_quality": report,
            })

    def run_pipeline(
        self,
        classifier_thresholds: dict[str, float] | None = None,
        priority_weights: dict[str, float] | None = None,
        budget: float = 30.0,
        min_per_region: int = 2,
        site_scope: str = "blind",
    ) -> dict[str, Any]:
        """Execute end-to-end offline pipeline and atomically persist structured summary artifact."""
        with self._lock:
            if self.cleaned is None or self.validation_report is None:
                self.import_datasets(self.dataset_dir)

            assert self.cleaned is not None and self.validation_report is not None

            det = fit_and_predict_detection_model(self.cleaned)
            occ = run_dynamic_occupancy_model(self.cleaned, det)
            cls = classify_ghost_populations(self.cleaned, det, occ, thresholds=classifier_thresholds)
            unc = compute_uncertainty_diagnostics(self.cleaned, det, occ, cls)
            prio = compute_prioritization(self.cleaned, occ, cls, weights=priority_weights)
            opt = optimize_field_sites(
                prio["site_priorities"],
                budget=budget,
                min_per_region=min_per_region,
                site_scope=site_scope,
            )

            self.detection = det
            self.occupancy = occ
            self.classification = cls
            self.uncertainty = unc
            self.prioritization = prio
            self.optimization = opt
            self.last_run_at = datetime.now(timezone.utc).isoformat()
            self.run_config = {
                "classifier_thresholds": {**DEFAULT_CLASSIFIER_THRESHOLDS, **(classifier_thresholds or {})},
                "priority_weights": prio["weights"],
                "budget": float(budget),
                "min_per_region": int(min_per_region),
                "site_scope": site_scope,
            }

            self._persist_artifact_snapshot()
            return copy.deepcopy(self._build_overview_unlocked())

    def optimize_only(
        self,
        budget: float = 30.0,
        min_per_region: int = 2,
        site_scope: str = "blind",
        weights: dict[str, float] | None = None,
    ) -> dict[str, Any]:
        """Re-run prioritization (if weights given) and MILP field site optimization without retraining HMM."""
        with self._lock:
            if self.occupancy is None:
                self.run_pipeline()
            assert self.cleaned is not None and self.occupancy is not None and self.classification is not None
            if weights is not None:
                new_prio = compute_prioritization(
                    self.cleaned,
                    self.occupancy,
                    self.classification,
                    weights=weights,
                )
            else:
                new_prio = self.prioritization
            assert new_prio is not None
            opt = optimize_field_sites(
                new_prio["site_priorities"],
                budget=budget,
                min_per_region=min_per_region,
                site_scope=site_scope,
            )
            self.prioritization = new_prio
            self.optimization = opt
            self.run_config = {
                **self.run_config,
                "budget": float(budget),
                "min_per_region": int(min_per_region),
                "site_scope": site_scope,
                "priority_weights": new_prio["weights"],
            }
            self._persist_artifact_snapshot()
            return copy.deepcopy(opt)

    def _persist_artifact_snapshot(self) -> None:
        self.artifacts_dir.mkdir(parents=True, exist_ok=True)
        out_path = self.artifacts_dir / "latest_analysis.json"
        snapshot = {
            "last_run_at": self.last_run_at,
            "run_config": self.run_config,
            "overview": self._build_overview_unlocked(),
            "field_optimization": self.optimization,
        }
        payload = json.dumps(snapshot, indent=2, allow_nan=False)
        fd, tmp_name = tempfile.mkstemp(prefix="latest_", suffix=".tmp", dir=str(self.artifacts_dir))
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                fh.write(payload)
            os.replace(tmp_name, out_path)
        except Exception:
            try:
                os.unlink(tmp_name)
            except OSError:
                pass
            raise

    def _build_overview_unlocked(self) -> dict[str, Any]:
        assert self.cleaned is not None and self.validation_report is not None
        assert self.detection is not None and self.occupancy is not None
        assert self.classification is not None and self.prioritization is not None
        assert self.optimization is not None

        diags = self.classification["pair_diagnostics"]
        cal_diags = [d for d in diags if d["split"] == "CAL"]
        blind_diags = [d for d in diags if d["split"] == "BLIND"]

        naive_w0 = sum(d["naive_detected_w0"] for d in diags) / max(len(diags), 1)
        naive_w3 = sum(d["naive_detected_w3"] for d in diags) / max(len(diags), 1)
        psi_w0 = sum(d["psi_w0"] for d in diags) / max(len(diags), 1)
        psi_w3 = sum(d["psi_w3"] for d in diags) / max(len(diags), 1)

        return {
            "last_run_at": self.last_run_at,
            "run_config": self.run_config,
            "dataset_counts": {
                "total_sites": len(self.cleaned.sites),
                "cal_sites": len(self.cleaned.cal_sites),
                "blind_sites": len(self.cleaned.blind_sites),
                "species_count": len(self.cleaned.species),
                "unique_surveys": len(self.cleaned.surveys),
                "unique_detector_outputs": len(self.cleaned.detector_outputs),
                "waves": list(WAVES),
            },
            "headline_metrics": {
                "naive_occupancy_w0": round(naive_w0, 4),
                "naive_occupancy_w3": round(naive_w3, 4),
                "naive_change_w0_to_w3": round(naive_w3 - naive_w0, 4),
                "estimated_psi_w0": round(psi_w0, 4),
                "estimated_psi_w3": round(psi_w3, 4),
                "estimated_change_w0_to_w3": round(psi_w3 - psi_w0, 4),
                "cal_auc_roc": self.occupancy.validation_metrics["hmm_oof_auc_roc"],
                "cal_brier_score": self.occupancy.validation_metrics["hmm_oof_brier_score"],
            },
            "classification_summary": self.classification["summary_counts"],
            "cal_classifier_validation": self.classification.get("cal_transition_validation"),
            "split_breakdown": {
                "CAL": {
                    k: sum(1 for d in cal_diags if d["classification"] == k)
                    for k in ("POSSIBLE_GHOST_POPULATION", "POSSIBLE_GENUINE_LOCAL_LOSS", "DETECTION_UNCERTAINTY", "STABLE_POPULATION")
                },
                "BLIND": {
                    k: sum(1 for d in blind_diags if d["classification"] == k)
                    for k in ("POSSIBLE_GHOST_POPULATION", "POSSIBLE_GENUINE_LOCAL_LOSS", "DETECTION_UNCERTAINTY", "STABLE_POPULATION")
                },
            },
            "top_priority_sites": self.prioritization["site_priorities"][:10],
            "optimization_summary": {
                "status": self.optimization["status"],
                "site_scope": self.optimization["site_scope"],
                "selected_count": self.optimization["selected_count"],
                "total_cost": self.optimization["total_cost"],
                "budget_limit": self.optimization["budget_limit"],
                "regional_counts": self.optimization["regional_counts"],
                "constraints_satisfied": self.optimization["constraints_satisfied"],
            },
            "cal_blind_separation_rule": (
                "Official 60 CAL sites (20/region) defined by reference_occupancy.csv; 60 BLIND sites (20/region) "
                "have zero ground-truth labels and are predicted strictly out-of-sample."
            ),
        }

    def get_overview(self) -> dict[str, Any]:
        with self._lock:
            if self.occupancy is None:
                self.run_pipeline()
            return copy.deepcopy(self._build_overview_unlocked())

    def get_occupancy(
        self,
        species_id: str | None = None,
        region: str | None = None,
        split: str | None = None,
        wave: str | None = None,
        site_id: str | None = None,
        classification: str | None = None,
        limit: int = 200,
        offset: int = 0,
    ) -> dict[str, Any]:
        with self._lock:
            if self.occupancy is None:
                self.run_pipeline()
            assert self.cleaned is not None and self.occupancy is not None and self.classification is not None and self.prioritization is not None
            sp_f = species_id.strip().upper() if species_id else None
            reg_f = region.strip().upper() if region else None
            split_f = split.strip().upper() if split else None
            wave_f = wave.strip().upper() if wave else None
            site_f = site_id.strip().upper() if site_id else None
            cls_f = classification.strip().upper() if classification else None

            diag_map = {(d["site_id"], d["species_id"]): d for d in self.classification["pair_diagnostics"]}
            prio_map = {(p["site_id"], p["species_id"]): p for p in self.prioritization["pair_priorities"]}

            # Species trajectories across W0..W3 (scoped to region/split/species filters)
            by_sp_wave: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
            for (_sid, spid, w), rec in self.occupancy.predictions.items():
                if reg_f and rec["region"] != reg_f:
                    continue
                if split_f and rec["split"] != split_f:
                    continue
                if sp_f and spid != sp_f:
                    continue
                by_sp_wave[(spid, w)].append(rec)

            species_trajectories: list[dict[str, Any]] = []
            for spid, sp_meta in sorted(self.cleaned.species.items()):
                if sp_f and spid != sp_f:
                    continue
                waves_out = []
                for w in WAVES:
                    rows = by_sp_wave.get((spid, w), [])
                    if not rows:
                        continue
                    n = len(rows)
                    waves_out.append({
                        "wave": w,
                        "mean_psi": round(sum(r["psi_t"] for r in rows) / n, 4),
                        "mean_ci_low": round(sum(r["ci_low"] for r in rows) / n, 4),
                        "mean_ci_high": round(sum(r["ci_high"] for r in rows) / n, 4),
                        "mean_p_effective": round(sum(r["p_effective"] for r in rows) / n, 4),
                        "naive_detection_rate": round(sum(r["naive_detected"] for r in rows) / n, 4),
                        "total_observed_detections": sum(int(r["observed_detections"]) for r in rows),
                        "mean_active_minutes": round(sum(r["total_active_minutes"] for r in rows) / n, 1),
                    })
                species_trajectories.append({
                    "species_id": spid,
                    "species_name": sp_meta["display_name"],
                    "guild": sp_meta["guild"],
                    "conservation_weight": int(sp_meta["conservation_weight"]),
                    "audio_suitability": float(sp_meta["audio_suitability"]),
                    "camera_suitability": float(sp_meta["camera_suitability"]),
                    "waves": waves_out,
                })

            wave_cls_map = self.classification["wave_classifications"]
            filtered_pairs = []
            for (sid, spid), traj in self.occupancy.pair_trajectories.items():
                if sp_f and spid != sp_f:
                    continue
                if reg_f and traj["region"] != reg_f:
                    continue
                if split_f and traj["split"] != split_f:
                    continue
                if site_f and sid != site_f:
                    continue
                d = diag_map[(sid, spid)]
                p_info = prio_map[(sid, spid)]
                if wave_f:
                    w_cls_rec = wave_cls_map.get((sid, spid, wave_f))
                    if not w_cls_rec:
                        continue
                    if cls_f and w_cls_rec["classification"] != cls_f:
                        continue
                    filtered_pairs.append({
                        **w_cls_rec,
                        "priority_score": p_info["priority_score"],
                    })
                else:
                    if cls_f and d["classification"] != cls_f:
                        continue
                    filtered_pairs.append({
                        **d,
                        "priority_score": p_info["priority_score"],
                        "waves": traj["waves"],
                    })

            filtered_pairs.sort(key=lambda r: r.get("priority_score", 0.0), reverse=True)
            return copy.deepcopy({
                "species_catalog": list(self.cleaned.species.values()),
                "species_trajectories": species_trajectories,
                "total_matching_records": len(filtered_pairs),
                "offset": offset,
                "limit": limit,
                "records": filtered_pairs[offset : offset + limit],
            })

    def get_trends(
        self,
        region: str | None = None,
        split: str | None = None,
        species_id: str | None = None,
    ) -> dict[str, Any]:
        with self._lock:
            if self.occupancy is None:
                self.run_pipeline()
            assert self.cleaned is not None and self.occupancy is not None
            reg_f = region.strip().upper() if region else None
            split_f = split.strip().upper() if split else None
            sp_f = species_id.strip().upper() if species_id else None

            by_wave: dict[str, list[dict[str, Any]]] = defaultdict(list)
            by_region_wave: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)

            for (_sid, spid, w), rec in self.occupancy.predictions.items():
                if reg_f and rec["region"] != reg_f:
                    continue
                if split_f and rec["split"] != split_f:
                    continue
                if sp_f and spid != sp_f:
                    continue
                by_wave[w].append(rec)
                by_region_wave[(rec["region"], w)].append(rec)

            def _agg_wave_list(wave_rows: dict[str, list[dict[str, Any]]]) -> list[dict[str, Any]]:
                out = []
                for w in WAVES:
                    rows = wave_rows.get(w, [])
                    if not rows:
                        continue
                    n = len(rows)
                    out.append({
                        "wave": w,
                        "naive_detection_rate": round(sum(r["naive_detected"] for r in rows) / n, 4),
                        "estimated_occupancy": round(sum(r["psi_t"] for r in rows) / n, 4),
                        "ci_low": round(sum(r["ci_low"] for r in rows) / n, 4),
                        "ci_high": round(sum(r["ci_high"] for r in rows) / n, 4),
                        "mean_p_effective": round(sum(r["p_effective"] for r in rows) / n, 4),
                        "mean_active_minutes": round(sum(r["total_active_minutes"] for r in rows) / n, 1),
                        "mean_canopy_fraction": round(sum(r["canopy_fraction"] for r in rows) / n, 3),
                        "mean_disturbance_index": round(sum(r["disturbance_index"] for r in rows) / n, 3),
                        "mean_fragmentation": round(sum(r["fragmentation"] for r in rows) / n, 3),
                    })
                return out

            regional_trends = {}
            for reg in ("NORTH", "CENTRAL", "SOUTH"):
                reg_map = {w: by_region_wave.get((reg, w), []) for w in WAVES}
                if any(reg_map.values()):
                    regional_trends[reg] = _agg_wave_list(reg_map)

            return copy.deepcopy({
                "filters": {"region": reg_f, "split": split_f, "species_id": sp_f},
                "overall_wave_trends": _agg_wave_list(by_wave),
                "regional_wave_trends": regional_trends,
            })

    def get_alerts(
        self,
        classification: str | None = None,
        region: str | None = None,
        split: str | None = None,
        species_id: str | None = None,
        limit: int = 120,
        offset: int = 0,
    ) -> dict[str, Any]:
        with self._lock:
            if self.occupancy is None:
                self.run_pipeline()
            assert self.classification is not None and self.prioritization is not None
            cls_f = classification.strip().upper() if classification else None
            reg_f = region.strip().upper() if region else None
            split_f = split.strip().upper() if split else None
            sp_f = species_id.strip().upper() if species_id else None

            prio_map = {(p["site_id"], p["species_id"]): p for p in self.prioritization["pair_priorities"]}

            items = []
            for d in self.classification["pair_diagnostics"]:
                if cls_f and d["classification"] != cls_f:
                    continue
                elif not cls_f and d["classification"] == "STABLE_POPULATION":
                    continue
                if reg_f and d["region"] != reg_f:
                    continue
                if split_f and d["split"] != split_f:
                    continue
                if sp_f and d["species_id"] != sp_f:
                    continue
                p_info = prio_map[(d["site_id"], d["species_id"])]
                items.append({
                    **d,
                    "priority_score": p_info["priority_score"],
                    "factor_scores": p_info["factor_scores"],
                })

            items.sort(key=lambda r: r["priority_score"], reverse=True)
            return copy.deepcopy({
                "summary_counts": self.classification["summary_counts"],
                "total_matching_alerts": len(items),
                "offset": offset,
                "limit": limit,
                "alerts": items[offset : offset + limit],
            })

    def get_uncertainty(self) -> dict[str, Any]:
        with self._lock:
            if self.occupancy is None:
                self.run_pipeline()
            assert self.uncertainty is not None
            return copy.deepcopy(self.uncertainty)

    def get_validation(self) -> dict[str, Any]:
        with self._lock:
            if self.occupancy is None:
                self.run_pipeline()
            assert (
                self.validation_report is not None
                and self.detection is not None
                and self.occupancy is not None
                and self.classification is not None
            )
            return copy.deepcopy({
                "data_quality": self.validation_report,
                "detection_model": {
                    "validation_metrics": self.detection.validation_metrics,
                    "fp_base_rate": self.detection.fp_base_rate,
                    "top_coefficients": self.detection.tp_coefficients,
                },
                "occupancy_model": {
                    "validation_metrics": self.occupancy.validation_metrics,
                    "model_parameters": self.occupancy.model_parameters,
                },
                "classifier_validation": self.classification.get("cal_transition_validation"),
            })

    def get_field_results(
        self,
        region: str | None = None,
        split: str | None = None,
        limit: int = 200,
        offset: int = 0,
    ) -> dict[str, Any]:
        with self._lock:
            if self.occupancy is None:
                self.run_pipeline()
            assert self.prioritization is not None and self.optimization is not None
            reg_f = region.strip().upper() if region else None
            split_f = split.strip().upper() if split else None

            sites = [
                s
                for s in self.prioritization["site_priorities"]
                if (not reg_f or s["region"] == reg_f) and (not split_f or s["split"] == split_f)
            ]
            selected_ids = {s["site_id"] for s in self.optimization.get("selected_sites", [])}
            sites_annotated = [{**s, "selected_for_audit": s["site_id"] in selected_ids} for s in sites]
            return copy.deepcopy({
                "priority_weights": self.prioritization["weights"],
                "optimization": self.optimization,
                "total_matching_sites": len(sites_annotated),
                "offset": offset,
                "limit": limit,
                "sites": sites_annotated[offset : offset + limit],
            })


ghost_pipeline = GhostPopulationPipeline()
