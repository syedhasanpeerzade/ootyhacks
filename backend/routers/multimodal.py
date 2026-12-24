"""FastAPI router for Multimodal Wildlife Intelligence & 12-Agent Orchestration."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from database import get_db
from multimodal import (
    ALLOWED_AUDIO_EXTS,
    ALLOWED_IMAGE_EXTS,
    ALLOWED_VIDEO_EXTS,
    MAX_AUDIO_BYTES,
    MAX_IMAGE_BYTES,
    MAX_VIDEO_BYTES,
    MAX_VIDEO_FRAMES,
)
from multimodal.orchestrator import multimodal_orchestrator
from multimodal.schemas import MasterCoordinatorReport, MultimodalRunRecord
from services.habitat_service import find_matching_habitat

router = APIRouter(prefix="/multimodal", tags=["Multimodal 12-Agent Intelligence"])


async def _read_bounded_upload(file: UploadFile, max_bytes: int, allowed_exts: set[str], label: str) -> tuple[bytes, str]:
    filename = file.filename or f"{label}"
    ext = Path(filename).suffix.lower()
    if ext not in allowed_exts:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported {label} file format '{ext}'. Allowed: {', '.join(sorted(allowed_exts))}",
        )
    buf = bytearray()
    while True:
        chunk = await file.read(65536)
        if not chunk:
            break
        buf.extend(chunk)
        if len(buf) > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=f"{label.title()} file '{filename}' exceeds {max_bytes // (1024 * 1024)} MB limit.",
            )
    if not buf:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Uploaded {label} file '{filename}' is empty.",
        )
    return bytes(buf), filename


@router.post("/analyze")
async def submit_multimodal_observation(
    images: list[UploadFile] = File(default=[]),
    camera_capture: UploadFile | None = File(default=None),
    animal_audio: UploadFile | None = File(default=None),
    voice_audio: UploadFile | None = File(default=None),
    video: UploadFile | None = File(default=None),
    video_frames: list[UploadFile] = File(default=[]),
    video_audio: UploadFile | None = File(default=None),
    text_description: str = Form(default=""),
    voice_transcript: str = Form(default=""),
    latitude: float | None = Form(default=None),
    longitude: float | None = Form(default=None),
    manual_location: str | None = Form(default=None),
    privacy_mask_gps: bool = Form(default=True),
    allow_network: bool = Form(default=True),
    run_sync: bool = Form(default=False),
    db: Session = Depends(get_db),
) -> JSONResponse:
    """Ingest any combination of camera, photos, animal/voice audio, video, text, and GPS across 12 AI agents."""
    if latitude is not None and not (-90.0 <= latitude <= 90.0):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="latitude must be between -90 and 90.")
    if longitude is not None and not (-180.0 <= longitude <= 180.0):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="longitude must be between -180 and 180.")
    if len(video_frames) > MAX_VIDEO_FRAMES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"At most {MAX_VIDEO_FRAMES} representative video frames may be attached per run.",
        )

    image_payloads: list[tuple[bytes, str, str]] = []
    audio_payloads: list[tuple[bytes, str, str, str | None]] = []
    video_payload: tuple[bytes, str] | None = None
    video_frame_payloads: list[tuple[bytes, str]] = []
    video_audio_payload: tuple[bytes, str] | None = None
    input_modalities: list[str] = []

    if camera_capture is not None and camera_capture.filename:
        raw, fn = await _read_bounded_upload(camera_capture, MAX_IMAGE_BYTES, ALLOWED_IMAGE_EXTS, "camera")
        image_payloads.append((raw, fn, "camera"))
        input_modalities.append("camera")

    for img in images:
        if img and img.filename:
            raw, fn = await _read_bounded_upload(img, MAX_IMAGE_BYTES, ALLOWED_IMAGE_EXTS, "image")
            image_payloads.append((raw, fn, "upload"))
            if "image" not in input_modalities:
                input_modalities.append("image")

    if animal_audio is not None and animal_audio.filename:
        raw, fn = await _read_bounded_upload(animal_audio, MAX_AUDIO_BYTES, ALLOWED_AUDIO_EXTS, "audio")
        audio_payloads.append((raw, fn, "animal_audio", None))
        input_modalities.append("animal_audio")

    if voice_audio is not None and voice_audio.filename:
        raw, fn = await _read_bounded_upload(voice_audio, MAX_AUDIO_BYTES, ALLOWED_AUDIO_EXTS, "voice_audio")
        audio_payloads.append((raw, fn, "voice_audio", voice_transcript.strip() or None))
        input_modalities.append("voice_audio")

    if video is not None and video.filename:
        video_payload = await _read_bounded_upload(video, MAX_VIDEO_BYTES, ALLOWED_VIDEO_EXTS, "video")
        input_modalities.append("video")

    for vf in video_frames:
        if vf and vf.filename:
            raw, fn = await _read_bounded_upload(vf, MAX_IMAGE_BYTES, ALLOWED_IMAGE_EXTS, "video_frame")
            video_frame_payloads.append((raw, fn))
            if "video" not in input_modalities:
                input_modalities.append("video")

    if video_audio is not None and video_audio.filename:
        video_audio_payload = await _read_bounded_upload(video_audio, MAX_AUDIO_BYTES, ALLOWED_AUDIO_EXTS, "video_audio")

    combined_text = "\n".join(p.strip() for p in (text_description, voice_transcript) if p and p.strip())
    if text_description.strip() or voice_transcript.strip():
        input_modalities.append("text")
    if (latitude is not None and longitude is not None) or (manual_location and manual_location.strip()):
        input_modalities.append("gps" if (latitude is not None and longitude is not None) else "location")

    has_actionable = any(
        [
            bool(image_payloads),
            bool(audio_payloads),
            video_payload is not None,
            bool(video_frame_payloads),
            bool(combined_text),
        ]
    )
    if not has_actionable:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide at least one observation modality (camera capture, photo, animal/voice audio, video, or text description).",
        )

    # Read-only match against Canopy AI Habitat DB (never writes/modifies existing DB rows)
    matched_hab = find_matching_habitat(db, latitude, longitude)
    matched_hab_dict = (
        {
            "id": matched_hab.id,
            "name": matched_hab.name,
            "category": matched_hab.category,
            "significance_score": matched_hab.significance_score,
        }
        if matched_hab
        else None
    )

    run = multimodal_orchestrator.create_initial_run(
        input_modalities=input_modalities,
        text_description=text_description.strip() or voice_transcript.strip(),
        latitude=latitude,
        longitude=longitude,
        manual_location=manual_location.strip() if manual_location else None,
        privacy_mask_gps=privacy_mask_gps,
        metadata={"matched_habitat_id": matched_hab_dict["id"] if matched_hab_dict else None},
    )

    coro = multimodal_orchestrator.execute_run(
        run.run_id,
        image_payloads=image_payloads,
        audio_payloads=audio_payloads,
        video_payload=video_payload,
        video_frame_payloads=video_frame_payloads,
        video_audio_payload=video_audio_payload,
        text_description=text_description.strip() or voice_transcript.strip(),
        latitude=latitude,
        longitude=longitude,
        manual_location=manual_location.strip() if manual_location else None,
        privacy_mask_gps=privacy_mask_gps,
        matched_habitat_dict=matched_hab_dict,
        allow_network=allow_network,
    )

    if run_sync:
        finished = await coro
        return JSONResponse(status_code=status.HTTP_200_OK, content=finished.model_dump(mode="json"))

    multimodal_orchestrator.schedule_background_run(coro)
    return JSONResponse(status_code=status.HTTP_202_ACCEPTED, content=run.model_dump(mode="json"))


@router.get("/runs")
def list_multimodal_runs(limit: int = Query(default=20, ge=1, le=100)) -> list[dict[str, Any]]:
    """List recent multimodal 12-agent runs."""
    return multimodal_orchestrator.list_runs(limit=limit)


@router.get("/runs/{run_id}", response_model=MultimodalRunRecord)
def get_multimodal_run(run_id: str) -> MultimodalRunRecord:
    """Poll live 12-agent status, execution progress, logs, API telemetry, and coordinator report."""
    run = multimodal_orchestrator.get_run(run_id)
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Multimodal run '{run_id}' not found.")
    return run


@router.get("/runs/{run_id}/report", response_model=MasterCoordinatorReport)
def export_multimodal_report(run_id: str) -> MasterCoordinatorReport:
    """Return finalized Master Coordinator Wildlife Intelligence Report for JSON export."""
    run = multimodal_orchestrator.get_run(run_id)
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Multimodal run '{run_id}' not found.")
    if run.master_report is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Run '{run_id}' is still {run.overall_status}; report not yet finalized.",
        )
    return run.master_report
