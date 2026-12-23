"""Pydantic v2 response schemas matching the Beyond the Canopy JSON contracts.

Supports:
  - Audio endpoint (`POST /api/audio/analyze`) — original 14-key contract preserved.
  - Image endpoint (`POST /api/image/analyze`) — animals, plants, fungi + quality.
  - Multimodal endpoint (`POST /api/biodiversity/analyze`) — late fusion + ecology.
  - Health endpoint (`GET /api/health`).
"""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class DetectionItem(BaseModel):
    species: str
    common_name: str
    scientific_name: str | None = None
    confidence: float
    start_time: float
    end_time: float


class ObservationResponse(BaseModel):
    """Exact integration contract for audio biodiversity analysis."""

    observation_id: str
    modality: str = "audio"
    predicted_species: str | None = None
    scientific_name: str | None = None
    confidence: float | None = None
    biological_signal: bool | None = None
    unknown_candidate: bool = False
    novelty_score: float | None = None
    noise_type: str | None = None
    review_status: str = "pending"
    explanation: str = ""
    audio_duration: float | None = None
    spectrogram_path: str | None = None
    detections: list[DetectionItem] = Field(default_factory=list)


class ImageObservationResponse(BaseModel):
    """Structured response contract for organism image analysis."""

    observation_id: str
    modality: str = "image"
    organism_group: str | None = None
    predicted_species: str | None = None
    scientific_name: str | None = None
    confidence: float | None = None
    unknown_candidate: bool = False
    novelty_score: float | None = None
    quality_status: str = "acceptable"
    quality_details: dict[str, Any] = Field(default_factory=dict)
    bounding_boxes: list[dict[str, Any]] = Field(default_factory=list)
    predictions: list[dict[str, Any]] = Field(default_factory=list)
    ecological_context: dict[str, Any] = Field(default_factory=dict)
    evidence: list[dict[str, Any]] = Field(default_factory=list)
    explanation: str = ""
    review_status: str = "pending"


class MultimodalBiodiversityResponse(BaseModel):
    """Combined multimodal response contract (audio + image + ecology late fusion)."""

    observation_id: str
    modality: str = "multimodal"
    organism_group: str | None = None
    predicted_species: str | None = None
    scientific_name: str | None = None
    confidence: float | None = None
    unknown_candidate: bool = False
    novelty_score: float | None = None
    quality_status: str = "acceptable"
    agreement_status: str = "single_modality"
    ecological_context: dict[str, Any] = Field(default_factory=dict)
    evidence: list[dict[str, Any]] = Field(default_factory=list)
    explanation: str = ""
    review_status: str = "pending"
    audio_details: dict[str, Any] | None = None
    image_details: dict[str, Any] | None = None


class HealthResponse(BaseModel):
    status: str
    service: str
    birdnet_version: str
    birdnet_backend: str
    birdnet_precision: str
    model_loaded: bool
    bioclip_available: bool = False
