"""Known wildlife species catalog endpoints."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from database import get_db
from models import Species
from schemas import SpeciesCreate, SpeciesResponse

router = APIRouter(prefix="/species", tags=["Species"])


@router.get("", response_model=list[SpeciesResponse])
def list_species(db: Session = Depends(get_db)) -> list[SpeciesResponse]:
    """Return all cataloged wildlife species."""
    return db.query(Species).order_by(Species.common_name.asc()).all()


@router.get("/{species_id}", response_model=SpeciesResponse)
def get_species(species_id: int, db: Session = Depends(get_db)) -> SpeciesResponse:
    """Return a single species by ID."""
    sp = db.get(Species, species_id)
    if sp is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Species not found.")
    return sp


@router.post("", response_model=SpeciesResponse, status_code=status.HTTP_201_CREATED)
def create_species(payload: SpeciesCreate, db: Session = Depends(get_db)) -> SpeciesResponse:
    """Add a known species entry to the catalog."""
    existing = (
        db.query(Species)
        .filter((Species.common_name == payload.common_name) | (Species.scientific_name == payload.scientific_name))
        .first()
    )
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Species already exists in catalog.")
    sp = Species(**payload.model_dump(), is_demo_data=False)
    db.add(sp)
    db.commit()
    db.refresh(sp)
    return sp
