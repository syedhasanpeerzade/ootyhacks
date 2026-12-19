"""Observation listing, detail, and cross-modal evidence fusion endpoints."""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, joinedload

from database import get_db
from models import Observation
from routers.dashboard import _serialize_observation
from schemas import FusionRequest, FusionResponse, ObservationResponse
from services.fusion_service import fuse_observations

router = APIRouter(prefix="/observations", tags=["Observations & Evidence Fusion"])


@router.get("", response_model=list[ObservationResponse])
def list_observations(
    obs_status: Optional[str] = Query(default=None, alias="status"),
    observation_type: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> list[ObservationResponse]:
    """List observations with optional status and modality filters."""
    query = db.query(Observation).options(
        joinedload(Observation.primary_species),
        joinedload(Observation.habitat),
        joinedload(Observation.media_files),
        joinedload(Observation.detections),
    )
    if obs_status:
        query = query.filter(Observation.status == obs_status)
    if observation_type:
        query = query.filter(Observation.observation_type == observation_type)
    rows = query.order_by(Observation.observed_at.desc(), Observation.id.desc()).limit(limit).all()
    return [_serialize_observation(o) for o in rows]


@router.get("/{observation_id}", response_model=ObservationResponse)
def get_observation(observation_id: int, db: Session = Depends(get_db)) -> ObservationResponse:
    """Retrieve a single observation with detections, media files, and priority breakdown."""
    obs = (
        db.query(Observation)
        .options(
            joinedload(Observation.primary_species),
            joinedload(Observation.habitat),
            joinedload(Observation.media_files),
            joinedload(Observation.detections),
        )
        .filter(Observation.id == observation_id)
        .first()
    )
    if obs is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Observation not found.")
    return _serialize_observation(obs)


@router.post("/fuse", response_model=FusionResponse, status_code=status.HTTP_201_CREATED)
def fuse_observation_evidence(payload: FusionRequest, db: Session = Depends(get_db)) -> FusionResponse:
    """Combine audio and camera-trap image evidence when metadata confirms the same event."""
    try:
        result = fuse_observations(
            db,
            audio_observation_id=payload.audio_observation_id,
            image_observation_id=payload.image_observation_id,
            max_time_diff_minutes=payload.max_time_diff_minutes,
            max_distance_meters=payload.max_distance_meters,
            require_matching_metadata=payload.require_matching_metadata,
            notes=payload.notes,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return FusionResponse(**result)
