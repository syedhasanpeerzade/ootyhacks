"""Ghost Population — Sampling-Bias Correction & Ecological Intelligence module.

Completely additive offline engine for integrating multi-source ecological
survey datasets, calibrating imperfect detection & dynamic occupancy models
on CAL sites, and running independent inference & audit optimization on BLIND sites.
"""

from pathlib import Path

MODULE_DIR = Path(__file__).resolve().parent
DATASETS_DIR = MODULE_DIR / "datasets"
ARTIFACTS_DIR = MODULE_DIR / "artifacts"

WAVES = ("W0", "W1", "W2", "W3")
REGIONS = ("NORTH", "CENTRAL", "SOUTH")
__all__ = ["MODULE_DIR", "DATASETS_DIR", "ARTIFACTS_DIR", "WAVES", "REGIONS"]
