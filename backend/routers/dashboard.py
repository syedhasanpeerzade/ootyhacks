"""Biodiversity Dashboard API endpoints."""

from collections import Counter

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session, joinedload

from database import get_db
from models import Alert, Detection, DiscoveryCluster, Observation
from schemas import (
    AlertResponse,
    DashboardSummaryResponse,
    LocationPoint,
    ObservationResponse,
)

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])


def _serialize_observation(obs: Observation) -> ObservationResponse:
    return ObservationResponse(
        id=obs.id,
        observation_code=obs.observation_code,
        observation_type=obs.observation_type,
        status=obs.status,
        source_sensor_id=obs.source_sensor_id,
        event_group_id=obs.event_group_id,
        primary_species_id=obs.primary_species_id,
        primary_species_name=obs.primary_species.common_name if obs.primary_species else None,
        habitat_id=obs.habitat_id,
        habitat_name=obs.habitat.name if obs.habitat else None,
        habitat_category=obs.habitat.category if obs.habitat else None,
        latitude=obs.latitude,
        longitude=obs.longitude,
        observed_at=obs.observed_at,
        overall_confidence=obs.overall_confidence,
        priority_score=obs.priority_score,
        priority_category=obs.priority_category,
        priority_explanation=obs.priority_explanation,
        priority_factors=obs.priority_factors,
        fusion_summary=obs.fusion_summary,
        environmental_context=obs.environmental_context,
        notes=obs.notes,
        is_demo_data=obs.is_demo_data,
        is_simulated_prediction=obs.is_simulated_prediction,
        created_at=obs.created_at,
        media_files=obs.media_files,
        detections=obs.detections,
    )


@router.get("/summary", response_model=DashboardSummaryResponse)
def get_dashboard_summary(db: Session = Depends(get_db)) -> DashboardSummaryResponse:
    """Return top-level biodiversity monitoring statistics."""
    observations = db.query(Observation).options(joinedload(Observation.habitat)).all()
    status_counter = Counter(o.status for o in observations)
    habitat_counter = Counter(o.habitat.category if o.habitat else "unassigned" for o in observations)

    unique_species_ids = {
        o.primary_species_id for o in observations if o.status == "known_species" and o.primary_species_id is not None
    }
    unknown_detection_count = (
        db.query(Detection)
        .filter(Detection.is_unknown_candidate.is_(True), Detection.signal_class != "environmental_noise")
        .count()
    )
    active_clusters = db.query(DiscoveryCluster).count()
    open_alerts = db.query(Alert).filter(Alert.is_acknowledged.is_(False)).count()
    demo_count = sum(1 for o in observations if o.is_demo_data)
    real_upload_count = len(observations) - demo_count

    return DashboardSummaryResponse(
        total_observations=len(observations),
        known_species_observations=status_counter.get("known_species", 0),
        unique_known_species_count=len(unique_species_ids),
        unknown_candidate_count=unknown_detection_count,
        environmental_noise_count=status_counter.get("environmental_noise", 0),
        uncertain_count=status_counter.get("uncertain", 0),
        active_cluster_count=active_clusters,
        open_alert_count=open_alerts,
        demo_observation_count=demo_count,
        real_upload_count=real_upload_count,
        habitat_breakdown=dict(habitat_counter),
        status_breakdown=dict(status_counter),
        data_notice=(
            "Counts include seeded demo observations where is_demo_data=true. "
            "Demo AI predictions are clearly labeled and separated from confirmed expert identifications."
        ),
    )


@router.get("/recent-observations", response_model=list[ObservationResponse])
def get_recent_observations(
    limit: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
) -> list[ObservationResponse]:
    """Return the most recent observations with detections and media."""
    rows = (
        db.query(Observation)
        .options(
            joinedload(Observation.primary_species),
            joinedload(Observation.habitat),
            joinedload(Observation.media_files),
            joinedload(Observation.detections),
        )
        .order_by(Observation.observed_at.desc(), Observation.id.desc())
        .limit(limit)
        .all()
    )
    return [_serialize_observation(o) for o in rows]


@router.get("/locations", response_model=list[LocationPoint])
def get_observation_locations(
    limit: int = Query(default=200, ge=1, le=500),
    db: Session = Depends(get_db),
) -> list[LocationPoint]:
    """Return geolocated observations for map rendering."""
    rows = (
        db.query(Observation)
        .options(
            joinedload(Observation.habitat),
            joinedload(Observation.detections),
            joinedload(Observation.primary_species),
        )
        .filter(Observation.latitude.is_not(None), Observation.longitude.is_not(None))
        .order_by(Observation.priority_score.desc(), Observation.observed_at.desc())
        .limit(limit)
        .all()
    )
    points: list[LocationPoint] = []
    for o in rows:
        if o.primary_species:
            label = o.primary_species.common_name
        elif o.detections:
            label = max(o.detections, key=lambda d: d.confidence).predicted_label
        else:
            label = o.status.replace("_", " ").title()
        points.append(
            LocationPoint(
                observation_id=o.id,
                observation_code=o.observation_code,
                latitude=o.latitude,  # type: ignore[arg-type]
                longitude=o.longitude,  # type: ignore[arg-type]
                status=o.status,
                observation_type=o.observation_type,
                predicted_label=label,
                confidence=o.overall_confidence,
                priority_score=o.priority_score,
                priority_category=o.priority_category,
                habitat_name=o.habitat.name if o.habitat else None,
                habitat_category=o.habitat.category if o.habitat else None,
                observed_at=o.observed_at,
                is_demo_data=o.is_demo_data,
            )
        )
    return points


@router.get("/alerts", response_model=list[AlertResponse])
def get_dashboard_alerts(
    include_acknowledged: bool = Query(default=False),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> list[AlertResponse]:
    """Return high-priority researcher alerts."""
    query = db.query(Alert)
    if not include_acknowledged:
        query = query.filter(Alert.is_acknowledged.is_(False))
    return query.order_by(Alert.created_at.desc(), Alert.id.desc()).limit(limit).all()
