"""Ecological context and habitat management endpoints."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from database import get_db
from models import Habitat, Observation
from schemas import (
    EcologicalContextRequest,
    EcologicalContextResponse,
    HabitatCreate,
    HabitatResponse,
)
from services.habitat_service import get_or_create_habitat
from services.priority_service import apply_priority_to_observation

router = APIRouter(prefix="/ecology", tags=["Ecological Context"])


@router.get("/habitats", response_model=list[HabitatResponse])
def list_habitats(db: Session = Depends(get_db)) -> list[HabitatResponse]:
    """List stored habitats and ecological site metadata."""
    return db.query(Habitat).order_by(Habitat.name.asc()).all()


@router.post("/habitats", response_model=HabitatResponse, status_code=status.HTTP_201_CREATED)
def create_habitat(payload: HabitatCreate, db: Session = Depends(get_db)) -> HabitatResponse:
    """Create a habitat record for external or local ecological dataset integration."""
    existing = db.query(Habitat).filter(Habitat.name == payload.name).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Habitat with that name already exists.")
    habitat = Habitat(**payload.model_dump(), is_demo_data=False)
    db.add(habitat)
    db.commit()
    db.refresh(habitat)
    return habitat


@router.post("/context", response_model=EcologicalContextResponse, status_code=status.HTTP_201_CREATED)
def attach_ecological_context(
    payload: EcologicalContextRequest,
    db: Session = Depends(get_db),
) -> EcologicalContextResponse:
    """Store coordinates, habitat category, time, and optional environmental context.

    Does NOT invent missing environmental metadata or significance scores when not supplied.
    """
    if payload.habitat_id is not None:
        habitat = db.get(Habitat, payload.habitat_id)
        if habitat is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Habitat not found.")
    else:
        habitat = get_or_create_habitat(
            db,
            name=payload.habitat_name,
            category=payload.habitat_category,
            latitude=payload.latitude,
            longitude=payload.longitude,
            significance_score=payload.significance_score,
            data_source=payload.data_source,
            external_dataset_id=payload.external_dataset_id,
            environmental_metadata=payload.environmental_context,
        )

    priority_recalc = False
    new_score = None
    if payload.observation_id is not None:
        obs = db.get(Observation, payload.observation_id)
        if obs is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Observation not found.")
        obs.habitat_id = habitat.id
        obs.latitude = payload.latitude
        obs.longitude = payload.longitude
        if payload.observed_at is not None:
            obs.observed_at = payload.observed_at
        if payload.environmental_context is not None:
            obs.environmental_context = payload.environmental_context
        db.add(obs)
        db.flush()
        priority = apply_priority_to_observation(db, obs)
        priority_recalc = True
        new_score = priority.priority_score

    db.commit()
    db.refresh(habitat)

    missing_items = []
    if habitat.significance_score is None:
        missing_items.append("habitat significance_score")
    if payload.environmental_context is None:
        missing_items.append("environmental_context")
    completeness = (
        "All submitted ecological fields stored."
        if not missing_items
        else f"Stored without inventing missing data: {', '.join(missing_items)} left null."
    )

    return EcologicalContextResponse(
        habitat=HabitatResponse.model_validate(habitat),
        observation_id=payload.observation_id,
        latitude=payload.latitude,
        longitude=payload.longitude,
        observed_at=payload.observed_at,
        environmental_context=payload.environmental_context,
        data_completeness_note=completeness,
        priority_recalculated=priority_recalc,
        new_priority_score=new_score,
    )
