"""Additive FastAPI router for Ghost Population — Sampling-Bias Correction & Ecological Intelligence."""

from __future__ import annotations

import csv
import io
from typing import Any, Literal

from fastapi import APIRouter, File, HTTPException, Query, UploadFile, status
from pydantic import BaseModel, ConfigDict, Field, model_validator

from ghost_population.data_loader import EXPECTED_FILES
from ghost_population.pipeline import ghost_pipeline

router = APIRouter(prefix="/ghost", tags=["Ghost Population Intelligence"])

MAX_CSV_FILE_BYTES = 25 * 1024 * 1024
MAX_TOTAL_IMPORT_BYTES = 60 * 1024 * 1024

RegionType = Literal["NORTH", "CENTRAL", "SOUTH"]
SplitType = Literal["CAL", "BLIND"]
WaveType = Literal["W0", "W1", "W2", "W3"]
ClassificationType = Literal[
    "POSSIBLE_GHOST_POPULATION",
    "POSSIBLE_GENUINE_LOCAL_LOSS",
    "DETECTION_UNCERTAINTY",
    "STABLE_POPULATION",
]


class PriorityWeightsModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    occupancy_uncertainty: float = Field(default=0.25, ge=0.0, le=1.0, allow_inf_nan=False)
    genuine_local_loss_prob: float = Field(default=0.25, ge=0.0, le=1.0, allow_inf_nan=False)
    conservation_weight: float = Field(default=0.20, ge=0.0, le=1.0, allow_inf_nan=False)
    habitat_degradation: float = Field(default=0.15, ge=0.0, le=1.0, allow_inf_nan=False)
    detection_reliability_deficit: float = Field(default=0.15, ge=0.0, le=1.0, allow_inf_nan=False)

    @model_validator(mode="after")
    def _ensure_positive_total(self) -> "PriorityWeightsModel":
        total = (
            self.occupancy_uncertainty
            + self.genuine_local_loss_prob
            + self.conservation_weight
            + self.habitat_degradation
            + self.detection_reliability_deficit
        )
        if total <= 0.0:
            raise ValueError("Sum of priority weights must be greater than zero.")
        return self


class ClassifierThresholdsModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ghost_psi_min: float = Field(default=0.45, ge=0.05, le=0.95, allow_inf_nan=False)
    ghost_eff_det_max: float = Field(default=0.72, ge=0.05, le=0.98, allow_inf_nan=False)
    ghost_effort_drop_ratio: float = Field(default=0.78, ge=0.05, le=1.0, allow_inf_nan=False)
    loss_delta_min: float = Field(default=0.14, ge=0.02, le=0.8, allow_inf_nan=False)
    loss_psi_max: float = Field(default=0.52, ge=0.05, le=0.95, allow_inf_nan=False)
    uncertainty_ci_min: float = Field(default=0.36, ge=0.05, le=0.95, allow_inf_nan=False)
    uncertainty_det_min: float = Field(default=0.32, ge=0.02, le=0.90, allow_inf_nan=False)


class RunAnalysisRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    budget: float = Field(default=30.0, gt=0.0, le=500.0, allow_inf_nan=False)
    min_per_region: int = Field(default=2, ge=0, le=20)
    site_scope: Literal["blind", "cal", "all"] = Field(default="blind")
    priority_weights: PriorityWeightsModel | None = None
    classifier_thresholds: ClassifierThresholdsModel | None = None


class OptimizeSitesRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    budget: float = Field(default=30.0, gt=0.0, le=500.0, allow_inf_nan=False)
    min_per_region: int = Field(default=2, ge=0, le=20)
    site_scope: Literal["blind", "cal", "all"] = Field(default="blind")
    weights: PriorityWeightsModel | None = None


def _map_domain_error(exc: Exception) -> HTTPException:
    if isinstance(exc, FileNotFoundError):
        return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    if isinstance(exc, (ValueError, csv.Error)):
        return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(exc))


@router.post("/import")
def import_ghost_datasets(
    sites: UploadFile | None = File(default=None),
    species: UploadFile | None = File(default=None),
    habitat_by_wave: UploadFile | None = File(default=None),
    surveys: UploadFile | None = File(default=None),
    detector_outputs: UploadFile | None = File(default=None),
    reference_occupancy: UploadFile | None = File(default=None),
) -> dict[str, Any]:
    """Import bundled datasets (or validated staged CSV overrides) without altering raw source files."""
    uploads = {
        "sites": sites,
        "species": species,
        "habitat_by_wave": habitat_by_wave,
        "surveys": surveys,
        "detector_outputs": detector_outputs,
        "reference_occupancy": reference_occupancy,
    }
    uploaded_bytes: dict[str, bytes] = {}
    total_bytes = 0

    for key, f in uploads.items():
        if f is None:
            continue
        if f.filename and not f.filename.lower().endswith(".csv"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Uploaded file for '{key}' must be a .csv file.",
            )

        # Bounded chunked read to avoid unbounded memory allocation
        buf = bytearray()
        while True:
            chunk = f.file.read(65536)
            if not chunk:
                break
            buf.extend(chunk)
            if len(buf) > MAX_CSV_FILE_BYTES:
                raise HTTPException(
                    status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                    detail=f"Uploaded '{key}.csv' exceeds 25 MB per-file limit.",
                )
        total_bytes += len(buf)
        if total_bytes > MAX_TOTAL_IMPORT_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail="Combined uploaded CSV payload exceeds 60 MB limit.",
            )

        raw_bytes = bytes(buf)
        try:
            decoded_text = raw_bytes.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Uploaded CSV '{key}' is not valid UTF-8: {exc}",
            ) from exc

        if not decoded_text.strip():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Uploaded CSV '{key}' is empty.",
            )

        # Parse quoted/unquoted CSV headers robustly via csv.reader
        header_row = next(csv.reader(io.StringIO(decoded_text)), None)
        if not header_row:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Uploaded CSV '{key}' has no readable header row.",
            )
        cols = [c.strip() for c in header_row]
        missing_cols = [c for c in EXPECTED_FILES[key] if c not in cols]
        if missing_cols:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Uploaded '{key}.csv' missing required columns: {missing_cols}",
            )
        uploaded_bytes[f"{key}.csv"] = raw_bytes

    try:
        return ghost_pipeline.import_datasets(uploaded_csv_bytes=uploaded_bytes or None)
    except (FileNotFoundError, ValueError, csv.Error) as exc:
        raise _map_domain_error(exc) from exc


@router.post("/run-analysis")
def run_ghost_analysis(payload: RunAnalysisRequest | None = None) -> dict[str, Any]:
    """Run or re-run the offline detection, dynamic HMM occupancy, classification, and MILP pipeline."""
    req = payload or RunAnalysisRequest()
    try:
        return ghost_pipeline.run_pipeline(
            classifier_thresholds=req.classifier_thresholds.model_dump() if req.classifier_thresholds else None,
            priority_weights=req.priority_weights.model_dump() if req.priority_weights else None,
            budget=req.budget,
            min_per_region=req.min_per_region,
            site_scope=req.site_scope,
        )
    except (FileNotFoundError, ValueError, csv.Error) as exc:
        raise _map_domain_error(exc) from exc


@router.get("/overview")
def get_ghost_overview() -> dict[str, Any]:
    """Return high-level Ghost Population dataset stats, headline metrics, and classification counts."""
    try:
        return ghost_pipeline.get_overview()
    except (FileNotFoundError, ValueError, csv.Error) as exc:
        raise _map_domain_error(exc) from exc


@router.get("/occupancy")
def get_ghost_occupancy(
    species_id: str | None = Query(default=None),
    region: RegionType | None = Query(default=None),
    split: SplitType | None = Query(default=None),
    wave: WaveType | None = Query(default=None),
    site_id: str | None = Query(default=None),
    classification: ClassificationType | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=1200),
    offset: int = Query(default=0, ge=0, le=10000),
) -> dict[str, Any]:
    """Return species W0..W3 occupancy trajectories, credible intervals, and paginated site-species records."""
    try:
        return ghost_pipeline.get_occupancy(
            species_id=species_id,
            region=region,
            split=split,
            wave=wave,
            site_id=site_id,
            classification=classification,
            limit=limit,
            offset=offset,
        )
    except (FileNotFoundError, ValueError, csv.Error) as exc:
        raise _map_domain_error(exc) from exc


@router.get("/trends")
def get_ghost_trends(
    region: RegionType | None = Query(default=None),
    split: SplitType | None = Query(default=None),
    species_id: str | None = Query(default=None),
) -> dict[str, Any]:
    """Compare naive observed detections vs corrected dynamic HMM occupancy across waves W0..W3."""
    try:
        return ghost_pipeline.get_trends(region=region, split=split, species_id=species_id)
    except (FileNotFoundError, ValueError, csv.Error) as exc:
        raise _map_domain_error(exc) from exc


@router.get("/alerts")
def get_ghost_alerts(
    classification: ClassificationType | None = Query(default=None),
    region: RegionType | None = Query(default=None),
    split: SplitType | None = Query(default=None),
    species_id: str | None = Query(default=None),
    limit: int = Query(default=120, ge=1, le=1200),
    offset: int = Query(default=0, ge=0, le=10000),
) -> dict[str, Any]:
    """List Ghost Population, Genuine Local Loss, and Detection Uncertainty alerts ranked by priority."""
    try:
        return ghost_pipeline.get_alerts(
            classification=classification,
            region=region,
            split=split,
            species_id=species_id,
            limit=limit,
            offset=offset,
        )
    except (FileNotFoundError, ValueError, csv.Error) as exc:
        raise _map_domain_error(exc) from exc


@router.get("/uncertainty")
def get_ghost_uncertainty() -> dict[str, Any]:
    """Return credible-interval width diagnostics, high-uncertainty pairs, and species verification needs."""
    try:
        return ghost_pipeline.get_uncertainty()
    except (FileNotFoundError, ValueError, csv.Error) as exc:
        raise _map_domain_error(exc) from exc


@router.get("/validation")
def get_ghost_validation() -> dict[str, Any]:
    """Return data-quality audit, CAL GroupKFold ROC-AUC / Brier / log-loss metrics, and calibration bins."""
    try:
        return ghost_pipeline.get_validation()
    except (FileNotFoundError, ValueError, csv.Error) as exc:
        raise _map_domain_error(exc) from exc


@router.post("/optimize-sites")
def post_optimize_field_sites(payload: OptimizeSitesRequest | None = None) -> dict[str, Any]:
    """Solve exact MILP site selection maximizing priority subject to budget and regional quotas."""
    req = payload or OptimizeSitesRequest()
    try:
        return ghost_pipeline.optimize_only(
            budget=req.budget,
            min_per_region=req.min_per_region,
            site_scope=req.site_scope,
            weights=req.weights.model_dump() if req.weights else None,
        )
    except (FileNotFoundError, ValueError, csv.Error) as exc:
        raise _map_domain_error(exc) from exc


@router.get("/field-results")
def get_ghost_field_results(
    region: RegionType | None = Query(default=None),
    split: SplitType | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=1000),
    offset: int = Query(default=0, ge=0, le=10000),
) -> dict[str, Any]:
    """Return ranked site investigation priorities and latest constrained MILP field selection plan."""
    try:
        return ghost_pipeline.get_field_results(region=region, split=split, limit=limit, offset=offset)
    except (FileNotFoundError, ValueError, csv.Error) as exc:
        raise _map_domain_error(exc) from exc
