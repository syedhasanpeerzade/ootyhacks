"""Ecological habitat management and geospatial helper service."""

import math
from typing import Optional

from sqlalchemy.orm import Session

from models import Habitat


def haversine_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Compute great-circle distance in meters between two WGS84 coordinates."""
    r = 6_371_000.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def find_matching_habitat(
    db: Session,
    latitude: Optional[float],
    longitude: Optional[float],
    habitat_id: Optional[int] = None,
) -> Optional[Habitat]:
    """Find an explicit habitat by ID or the nearest habitat within its configured radius."""
    if habitat_id is not None:
        return db.get(Habitat, habitat_id)

    if latitude is None or longitude is None:
        return None

    best_match: Optional[Habitat] = None
    best_distance = float("inf")

    for habitat in db.query(Habitat).all():
        if habitat.latitude is None or habitat.longitude is None or habitat.radius_km is None:
            continue
        dist_m = haversine_meters(latitude, longitude, habitat.latitude, habitat.longitude)
        if dist_m <= habitat.radius_km * 1000.0 and dist_m < best_distance:
            best_match = habitat
            best_distance = dist_m

    return best_match


def get_or_create_habitat(
    db: Session,
    name: Optional[str],
    category: str,
    latitude: float,
    longitude: float,
    significance_score: Optional[float] = None,
    data_source: str = "user_submitted",
    external_dataset_id: Optional[str] = None,
    environmental_metadata: Optional[dict] = None,
) -> Habitat:
    """Retrieve an existing habitat by name or create a new one without inventing missing metadata."""
    target_name = name.strip() if name and name.strip() else f"{category.title()} Site ({latitude:.3f}, {longitude:.3f})"
    existing = db.query(Habitat).filter(Habitat.name == target_name).first()
    if existing:
        if significance_score is not None:
            existing.significance_score = significance_score
        if environmental_metadata is not None:
            existing.environmental_metadata = environmental_metadata
        if external_dataset_id is not None:
            existing.external_dataset_id = external_dataset_id
        db.add(existing)
        db.flush()
        return existing

    habitat = Habitat(
        name=target_name,
        category=category,
        latitude=latitude,
        longitude=longitude,
        radius_km=5.0,
        significance_score=significance_score,  # Explicitly left None when not supplied
        data_source=data_source,
        external_dataset_id=external_dataset_id,
        environmental_metadata=environmental_metadata,
        is_demo_data=False,
    )
    db.add(habitat)
    db.flush()
    return habitat
