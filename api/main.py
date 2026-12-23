"""FastAPI integration layer for Beyond the Canopy multimodal biodiversity engine.

Endpoints:
  - GET  /api/health
  - POST /api/audio/analyze
  - POST /api/image/analyze
  - POST /api/biodiversity/analyze
"""

from __future__ import annotations

import shutil
import tempfile
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from api.schemas import (
    HealthResponse,
    ImageObservationResponse,
    MultimodalBiodiversityResponse,
    ObservationResponse,
)
from audio_engine.preprocessing import AudioValidationError
from audio_engine.species_detection import BirdNETInferenceError, get_detector
from main import (
    analyze_audio_file,
    analyze_biodiversity_observation,
    analyze_image_file,
)
from vision_engine.image_preprocessing import ImageValidationError
from vision_engine.organism_detection import get_vision_detector

app = FastAPI(
    title="Beyond the Canopy — Multimodal Biodiversity AI API",
    description=(
        "Western Ghats biodiversity discovery engine supporting audio, images "
        "(animals, plants, fungi), ecological context, and open-set novelty flagging."
    ),
    version="0.2.0",
)

# Open CORS for hackathon frontend integration (restrict in production).
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health", response_model=HealthResponse)
def health_check() -> HealthResponse:
    detector = get_detector()
    vision_detector = get_vision_detector()
    return HealthResponse(
        status="ok",
        service="beyond-canopy-ai",
        birdnet_version=detector.version,
        birdnet_backend=detector.backend,
        birdnet_precision=detector.precision,
        model_loaded=detector.is_loaded,
        bioclip_available=vision_detector.dependencies_installed(),
    )


@app.post("/api/audio/analyze", response_model=ObservationResponse)
def analyze_uploaded_audio(
    file: UploadFile = File(..., description="Audio recording (.wav, .flac, .ogg, .aiff, etc.)"),
    observation_id: str | None = Query(default=None, description="Optional custom observation ID"),
    extract_embeddings: bool = Query(
        default=False,
        description="Set true to compute BirdNET embeddings (used for novelty/clustering).",
    ),
) -> ObservationResponse:
    filename = Path(file.filename or "upload.wav").name
    suffix = Path(filename).suffix or ".wav"

    with tempfile.TemporaryDirectory(prefix="btc_upload_") as tmp_dir:
        tmp_path = Path(tmp_dir) / f"input{suffix}"
        try:
            with tmp_path.open("wb") as out_f:
                shutil.copyfileobj(file.file, out_f)
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Failed to save upload: {exc}") from exc
        finally:
            file.file.close()

        try:
            result = analyze_audio_file(
                audio_path=tmp_path,
                observation_id=observation_id,
                extract_embeddings=extract_embeddings,
                save_json=True,
                strict_model=False,
            )
        except AudioValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except BirdNETInferenceError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Analysis failed: {exc}") from exc

    return ObservationResponse(**result)


@app.post("/api/image/analyze", response_model=ImageObservationResponse)
def analyze_uploaded_image(
    file: UploadFile = File(..., description="Organism image (.jpg, .jpeg, .png, .webp)"),
    observation_id: str | None = Query(default=None, description="Optional custom observation ID"),
    latitude: float | None = Query(default=None, description="Optional observation latitude"),
    longitude: float | None = Query(default=None, description="Optional observation longitude"),
    habitat: str | None = Query(default=None, description="Optional habitat description"),
    allow_network_ecology: bool = Query(
        default=True, description="Set false to use only local offline taxonomy cache."
    ),
) -> ImageObservationResponse:
    filename = Path(file.filename or "upload.jpg").name
    suffix = Path(filename).suffix or ".jpg"

    with tempfile.TemporaryDirectory(prefix="btc_img_upload_") as tmp_dir:
        tmp_path = Path(tmp_dir) / f"input{suffix}"
        try:
            with tmp_path.open("wb") as out_f:
                shutil.copyfileobj(file.file, out_f)
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Failed to save upload: {exc}") from exc
        finally:
            file.file.close()

        try:
            result = analyze_image_file(
                image_path=tmp_path,
                observation_id=observation_id,
                latitude=latitude,
                longitude=longitude,
                habitat=habitat,
                allow_network_ecology=allow_network_ecology,
                save_json=True,
            )
        except ImageValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Image analysis failed: {exc}") from exc

    return ImageObservationResponse(**result)


@app.post("/api/biodiversity/analyze", response_model=MultimodalBiodiversityResponse)
def analyze_multimodal_observation(
    audio_file: UploadFile | None = File(default=None, description="Optional audio recording"),
    image_file: UploadFile | None = File(default=None, description="Optional organism image"),
    observation_id: str | None = Form(default=None),
    latitude: float | None = Form(default=None),
    longitude: float | None = Form(default=None),
    habitat: str | None = Form(default=None),
    allow_network_ecology: bool = Form(default=True),
) -> MultimodalBiodiversityResponse:
    if audio_file is None and image_file is None:
        raise HTTPException(
            status_code=400,
            detail="Provide at least one modality (`audio_file` and/or `image_file`).",
        )

    with tempfile.TemporaryDirectory(prefix="btc_mm_upload_") as tmp_dir:
        tmp = Path(tmp_dir)
        audio_path: Path | None = None
        image_path: Path | None = None

        if audio_file is not None:
            a_suffix = Path(audio_file.filename or "audio.wav").suffix or ".wav"
            audio_path = tmp / f"audio{a_suffix}"
            try:
                with audio_path.open("wb") as out_f:
                    shutil.copyfileobj(audio_file.file, out_f)
            finally:
                audio_file.file.close()

        if image_file is not None:
            i_suffix = Path(image_file.filename or "image.jpg").suffix or ".jpg"
            image_path = tmp / f"image{i_suffix}"
            try:
                with image_path.open("wb") as out_f:
                    shutil.copyfileobj(image_file.file, out_f)
            finally:
                image_file.file.close()

        try:
            result = analyze_biodiversity_observation(
                audio_path=audio_path,
                image_path=image_path,
                observation_id=observation_id,
                latitude=latitude,
                longitude=longitude,
                habitat=habitat,
                allow_network_ecology=allow_network_ecology,
                save_json=True,
            )
        except (AudioValidationError, ImageValidationError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Multimodal analysis failed: {exc}") from exc

    return MultimodalBiodiversityResponse(**result)
