"""Read-only CSV loader for the six supplementary Ghost Population datasets."""

from __future__ import annotations

import csv
import hashlib
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from . import DATASETS_DIR

EXPECTED_FILES: dict[str, tuple[str, ...]] = {
    "sites": ("site_id", "region", "elevation_m", "initial_canopy", "initial_isolation", "audit_cost"),
    "species": ("species_id", "guild", "audio_suitability", "camera_suitability", "conservation_weight"),
    "habitat_by_wave": ("site_id", "wave", "canopy_fraction", "fragmentation", "disturbance_index", "water_availability"),
    "surveys": (
        "survey_id",
        "site_id",
        "wave",
        "replicate",
        "modality",
        "scheduled_minutes",
        "active_minutes",
        "noise_index",
        "obstruction_index",
        "rain_index",
        "firmware",
        "time_of_day",
    ),
    "detector_outputs": ("survey_id", "species_id", "reported_detection", "model_score", "event_count"),
    "reference_occupancy": ("site_id", "species_id", "wave", "occupied"),
}

FILENAMES: dict[str, str] = {
    "sites": "sites.csv",
    "species": "species.csv",
    "habitat_by_wave": "habitat_by_wave.csv",
    "surveys": "surveys.csv",
    "detector_outputs": "detector_outputs.csv",
    "reference_occupancy": "reference_occupancy.csv",
}


@dataclass
class RawDatasetBundle:
    """In-memory raw CSV tables loaded without modifying original files."""

    dataset_dir: Path
    tables: dict[str, list[dict[str, str]]]
    columns: dict[str, list[str]]
    file_metadata: dict[str, dict[str, Any]]


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def load_raw_datasets(dataset_dir: Path | str | None = None) -> RawDatasetBundle:
    """Load all 6 supplementary CSV files strictly in read-only mode."""
    target_dir = Path(dataset_dir) if dataset_dir else DATASETS_DIR
    if not target_dir.exists() or not target_dir.is_dir():
        raise FileNotFoundError(f"Ghost Population dataset directory does not exist: {target_dir}")

    tables: dict[str, list[dict[str, str]]] = {}
    columns: dict[str, list[str]] = {}
    file_metadata: dict[str, dict[str, Any]] = {}

    for table_key, filename in FILENAMES.items():
        path = target_dir / filename
        if not path.exists():
            raise FileNotFoundError(f"Required supplementary file missing: {path}")

        with path.open("r", encoding="utf-8-sig", newline="") as fh:
            reader = csv.DictReader(fh)
            fieldnames = [str(c).strip() for c in (reader.fieldnames or [])]
            expected_cols = EXPECTED_FILES[table_key]
            missing_cols = [c for c in expected_cols if c not in fieldnames]
            if missing_cols:
                raise ValueError(
                    f"Schema error in {filename}: missing required column(s) {missing_cols}; found {fieldnames}"
                )
            rows = list(reader)

        tables[table_key] = rows
        columns[table_key] = fieldnames
        file_metadata[table_key] = {
            "filename": filename,
            "path": str(path),
            "raw_rows": len(rows),
            "columns": fieldnames,
            "size_bytes": path.stat().st_size,
            "sha256": _sha256_file(path),
        }

    return RawDatasetBundle(
        dataset_dir=target_dir,
        tables=tables,
        columns=columns,
        file_metadata=file_metadata,
    )
