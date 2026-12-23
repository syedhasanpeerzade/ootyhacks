"""Visual intelligence camera-trap image analysis endpoints."""

import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from database import BASE_DIR, get_db
from models import Alert, Detection, MediaFile, Observation, Species
from schemas import BoundingBox, ImageAnalysisResponse, ImageDetectionItem
from services.habitat_service import find_matching_habitat
from services.image_service import analyze_image_file, validate_image_extension
from services.priority_service import apply_priority_to_observation

router = APIRouter(prefix="/images", tags=["Visual Intelligence"])

IMAGE_UPLOAD_DIR = BASE_DIR / "uploads" / "images"
IMAGE_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


@router.post("/analyze", response_model=ImageAnalysisResponse, status_code=status.HTTP_201_CREATED)
async def analyze_image(
    file: UploadFile = File(...),
    latitude: Optional[float] = Form(default=None, ge=-90, le=90),
    longitude: Optional[float] = Form(default=None, ge=-180, le=180),
    habitat_id: Optional[int] = Form(default=None),
    source_sensor_id: Optional[str] = Form(default=None),
    event_group_id: Optional[str] = Form(default=None),
    observed_at: Optional[datetime] = Form(default=None),
    notes: Optional[str] = Form(default=None),
    db: Session = Depends(get_db),
) -> ImageAnalysisResponse:
    """Upload a camera-trap image, detect animals via model adapter, and store results."""
    if not file.filename:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Image filename is required.")

    try:
        validate_image_extension(file.filename)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    content = await file.read()
    if not content:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded image file is empty.")

    uid = uuid.uuid4().hex[:10]
    safe_ext = Path(file.filename).suffix.lower()
    stored_name = f"img_{uid}{safe_ext}"
    stored_path = IMAGE_UPLOAD_DIR / stored_name
    stored_path.write_bytes(content)

    try:
        result = analyze_image_file(
            file_path=stored_path, original_filename=file.filename,
            latitude=latitude, longitude=longitude,
        )
    except Exception as exc:
        stored_path.unlink(missing_ok=True)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid image file: {exc}") from exc

    raw_detections = result["detections"]
    unknown_count = sum(1 for d in raw_detections if d["is_unknown_candidate"])

    if not raw_detections:
        # Missing/unavailable vision models do not prove the scene contains no life.
        obs_status = "uncertain"
        overall_conf = 0.0
        primary_species_id = None
    elif unknown_count > 0:
        obs_status = "unknown_candidate"
        overall_conf = max(float(d["confidence"]) for d in raw_detections)
        primary_species_id = None
    else:
        obs_status = "known_species"
        top_det = max(raw_detections, key=lambda d: d["confidence"])
        overall_conf = float(top_det["confidence"])
        sp = db.query(Species).filter(Species.common_name.ilike(top_det["predicted_label"])).first()
        primary_species_id = sp.id if sp else None

    matched_habitat = find_matching_habitat(db, latitude, longitude, habitat_id=habitat_id)

    obs = Observation(
        observation_code=f"IMG-{uid[:8].upper()}",
        observation_type="image",
        status=obs_status,
        source_sensor_id=source_sensor_id,
        event_group_id=event_group_id,
        primary_species_id=primary_species_id,
        habitat_id=matched_habitat.id if matched_habitat else None,
        latitude=latitude,
        longitude=longitude,
        observed_at=observed_at or datetime.now(timezone.utc),
        overall_confidence=overall_conf,
        environmental_context=(result.get("aiml_result") or {}).get("ecological_context"),
        notes=notes,
        is_demo_data=False,
        is_simulated_prediction=bool(result["is_simulated"]),
    )
    db.add(obs)
    db.flush()

    image_url = f"/media/images/{stored_name}"
    db.add(
        MediaFile(
            observation_id=obs.id,
            media_type="image",
            original_filename=file.filename,
            stored_path=str(stored_path),
            public_url=image_url,
            content_type=file.content_type,
            file_size_bytes=len(content),
            file_metadata={
                "width": result["width"], "height": result["height"], "mode": result["mode"],
                "quality": (result.get("aiml_result") or {}).get("quality_details"),
            },
        )
    )

    items: list[ImageDetectionItem] = []
    for det_raw in raw_detections:
        sp = db.query(Species).filter(Species.common_name.ilike(det_raw["predicted_label"])).first()
        det = Detection(
            observation_id=obs.id,
            species_id=sp.id if sp else None,
            modality="image",
            predicted_label=det_raw["predicted_label"],
            signal_class=det_raw["signal_class"],
            confidence=float(det_raw["confidence"]),
            is_unknown_candidate=bool(det_raw["is_unknown_candidate"]),
            requires_expert_review=bool(det_raw["requires_expert_review"]),
            alternative_predictions=det_raw.get("alternatives", []),
            bounding_box=det_raw.get("bounding_box"),
            features_summary={"image_width": result["width"], "image_height": result["height"]},
            embedding=result["embedding"],
            model_name=result["model_name"],
            model_version=result["model_version"],
            is_simulated=bool(result["is_simulated"]),
        )
        db.add(det)
        db.flush()
        bbox = BoundingBox(**det_raw["bounding_box"]) if det_raw.get("bounding_box") else None
        items.append(
            ImageDetectionItem(
                detection_id=det.id,
                predicted_label=det.predicted_label,
                species_id=det.species_id,
                confidence=round(det.confidence, 4),
                confidence_percent=round(det.confidence * 100.0, 1),
                bounding_box=bbox,
                signal_class=det.signal_class,
                is_unknown_candidate=det.is_unknown_candidate,
                requires_expert_review=det.requires_expert_review,
            )
        )

    priority = apply_priority_to_observation(db, obs)

    if unknown_count > 0:
        db.add(
            Alert(
                observation_id=obs.id,
                severity="high" if priority.priority_score >= 55.0 else "medium",
                title=f"Unidentified Camera-Trap Candidate ({obs.observation_code})",
                message=(
                    f"{unknown_count} uncertain animal detection(s) require expert verification."
                ),
                alert_type="unknown_candidate",
                is_demo_data=False,
            )
        )

    db.commit()

    if result["is_simulated"]:
        notice = "SIMULATED DEMO PREDICTION: Generated by DemoCameraTrapDetector fallback."
    elif result.get("model_available") is False:
        notice = "BioCLIP is unavailable; image quality and ecological context were assessed, but species recognition did not run."
    else:
        notice = "Detections produced by the configured BioCLIP vision model."

    return ImageAnalysisResponse(
        observation_id=obs.id,
        observation_code=obs.observation_code,
        status=obs.status,
        image_width=result["width"],
        image_height=result["height"],
        image_url=image_url,
        detections=items,
        unknown_candidate_count=unknown_count,
        model_name=result["model_name"],
        is_simulated_prediction=bool(result["is_simulated"]),
        prediction_notice=notice,
        priority=priority,
    )
