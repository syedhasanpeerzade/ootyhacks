"""Audio intelligence upload and analysis endpoints."""

import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from database import BASE_DIR, get_db
from models import Alert, Detection, MediaFile, Observation, Species
from schemas import AudioAnalysisResponse, DetectionResponse, PredictionAlternative
from services.audio_service import analyze_audio_file, validate_audio_extension
from services.habitat_service import find_matching_habitat
from services.priority_service import apply_priority_to_observation

router = APIRouter(prefix="/audio", tags=["Audio Intelligence"])

AUDIO_UPLOAD_DIR = BASE_DIR / "uploads" / "audio"
SPECTROGRAM_DIR = BASE_DIR / "generated" / "spectrograms"
AUDIO_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
SPECTROGRAM_DIR.mkdir(parents=True, exist_ok=True)


@router.post("/analyze", response_model=AudioAnalysisResponse, status_code=status.HTTP_201_CREATED)
async def analyze_audio(
    file: UploadFile = File(...),
    latitude: Optional[float] = Form(default=None, ge=-90, le=90),
    longitude: Optional[float] = Form(default=None, ge=-180, le=180),
    habitat_id: Optional[int] = Form(default=None),
    source_sensor_id: Optional[str] = Form(default=None),
    event_group_id: Optional[str] = Form(default=None),
    observed_at: Optional[datetime] = Form(default=None),
    notes: Optional[str] = Form(default=None),
    db: Session = Depends(get_db),
) -> AudioAnalysisResponse:
    """Upload a wildlife audio file, extract features, generate spectrogram, and classify via model adapter."""
    if not file.filename:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Audio filename is required.")

    try:
        validate_audio_extension(file.filename)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    content = await file.read()
    if not content:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded audio file is empty.")

    uid = uuid.uuid4().hex[:10]
    safe_ext = Path(file.filename).suffix.lower()
    stored_audio_name = f"audio_{uid}{safe_ext}"
    stored_audio_path = AUDIO_UPLOAD_DIR / stored_audio_name
    stored_audio_path.write_bytes(content)

    spec_name = f"spec_{uid}.png"
    spec_path = SPECTROGRAM_DIR / spec_name

    result = analyze_audio_file(
        file_path=stored_audio_path,
        original_filename=file.filename,
        spectrogram_output_path=spec_path,
    )
    pred = result["prediction"]
    signal_class = pred["signal_class"]
    is_unknown = bool(pred["is_unknown_candidate"])
    confidence = float(pred["confidence"])

    if signal_class == "environmental_noise":
        obs_status = "environmental_noise"
    elif is_unknown:
        obs_status = "unknown_candidate"
    elif signal_class == "uncertain":
        obs_status = "uncertain"
    else:
        obs_status = "known_species"

    matched_species = None
    if obs_status == "known_species":
        matched_species = (
            db.query(Species).filter(Species.common_name.ilike(pred["predicted_label"])).first()
        )

    matched_habitat = find_matching_habitat(db, latitude, longitude, habitat_id=habitat_id)

    obs = Observation(
        observation_code=f"AUD-{uid[:8].upper()}",
        observation_type="audio",
        status=obs_status,
        source_sensor_id=source_sensor_id,
        event_group_id=event_group_id,
        primary_species_id=matched_species.id if matched_species else None,
        habitat_id=matched_habitat.id if matched_habitat else None,
        latitude=latitude,
        longitude=longitude,
        observed_at=observed_at or datetime.now(timezone.utc),
        overall_confidence=confidence,
        notes=notes,
        is_demo_data=False,
        is_simulated_prediction=bool(result["is_simulated"]),
    )
    db.add(obs)
    db.flush()

    db.add(
        MediaFile(
            observation_id=obs.id,
            media_type="audio",
            original_filename=file.filename,
            stored_path=str(stored_audio_path),
            public_url=f"/media/audio/{stored_audio_name}",
            content_type=file.content_type,
            file_size_bytes=len(content),
            file_metadata=result["features"],
        )
    )

    spectrogram_url: Optional[str] = None
    if result["spectrogram_created"]:
        spectrogram_url = f"/media/spectrograms/{spec_name}"
        db.add(
            MediaFile(
                observation_id=obs.id,
                media_type="spectrogram",
                original_filename=spec_name,
                stored_path=str(spec_path),
                public_url=spectrogram_url,
                content_type="image/png",
                file_size_bytes=spec_path.stat().st_size if spec_path.exists() else None,
            )
        )

    detection = Detection(
        observation_id=obs.id,
        species_id=matched_species.id if matched_species else None,
        modality="audio",
        predicted_label=pred["predicted_label"],
        signal_class=signal_class,
        confidence=confidence,
        is_unknown_candidate=is_unknown,
        requires_expert_review=bool(pred["requires_expert_review"]),
        alternative_predictions=pred.get("alternatives", []),
        features_summary=result["features"],
        embedding=result["embedding"],
        model_name=result["model_name"],
        model_version=result["model_version"],
        is_simulated=bool(result["is_simulated"]),
    )
    db.add(detection)
    db.flush()

    priority = apply_priority_to_observation(db, obs)

    if is_unknown:
        db.add(
            Alert(
                observation_id=obs.id,
                severity="high" if priority.priority_score >= 55.0 else "medium",
                title=f"Unidentified Biological Audio Candidate ({obs.observation_code})",
                message=(
                    f"Low-confidence bioacoustic signal detected (confidence {confidence * 100:.1f}%). "
                    "Flagged as an unidentified candidate requiring expert verification."
                ),
                alert_type="unknown_candidate",
                is_demo_data=False,
            )
        )

    db.commit()
    db.refresh(detection)

    notice = (
        "SIMULATED DEMO PREDICTION: Generated by DemoBioacousticAdapter as a placeholder. "
        "Replace AudioModelAdapter with a real wildlife model (e.g., BirdNET) for production use."
        if result["is_simulated"]
        else "Audio was processed by the shared AIML pipeline; review its evidence and confidence before treating a candidate as identified."
    )

    return AudioAnalysisResponse(
        observation_id=obs.id,
        observation_code=obs.observation_code,
        status=obs.status,
        signal_class=signal_class,
        predicted_species=pred["predicted_label"],
        confidence=round(confidence, 4),
        confidence_percent=round(confidence * 100.0, 1),
        is_unknown_candidate=is_unknown,
        requires_expert_review=bool(pred["requires_expert_review"]),
        alternative_predictions=[PredictionAlternative(**a) for a in pred.get("alternatives", [])],
        spectrogram_url=spectrogram_url,
        audio_features=result["features"],
        model_name=result["model_name"],
        is_simulated_prediction=bool(result["is_simulated"]),
        prediction_notice=notice,
        priority=priority,
        detection=DetectionResponse.model_validate(detection),
    )
