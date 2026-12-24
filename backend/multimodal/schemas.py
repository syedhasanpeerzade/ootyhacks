"""Pydantic v2 contracts for standardized observations, calibrated fusion, 12 agents, and master reports."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


AgentStatus = Literal["waiting", "processing", "completed", "failed", "needs_verification"]
AgreementLevel = Literal[
    "unanimous",
    "partial_agreement",
    "conflicting",
    "single_modality",
    "insufficient",
]


class ImageEvidenceItem(BaseModel):
    evidence_id: str
    source_channel: Literal["camera", "upload", "video_frame"]
    filename: str
    media_url: Optional[str] = None
    width: Optional[int] = None
    height: Optional[int] = None
    quality_flags: list[str] = Field(default_factory=list)
    quality_score: float = Field(default=0.0, ge=0.0, le=1.0)
    visual_characteristics: dict[str, Any] = Field(default_factory=dict)
    detections: list[dict[str, Any]] = Field(default_factory=list)
    error: Optional[str] = None


class AudioEvidenceItem(BaseModel):
    evidence_id: str
    source_channel: Literal["animal_audio", "voice_audio", "video_audio"]
    filename: str
    media_url: Optional[str] = None
    spectrogram_url: Optional[str] = None
    duration_seconds: Optional[float] = None
    classified_as: Literal["wildlife_sound", "human_speech", "environmental_noise", "uncertain"]
    speech_transcript: Optional[str] = None
    transcript_source: Optional[str] = None
    acoustic_features: dict[str, Any] = Field(default_factory=dict)
    species_clues: list[dict[str, Any]] = Field(default_factory=list)
    error: Optional[str] = None


class VideoEvidenceItem(BaseModel):
    evidence_id: str
    filename: str
    media_url: Optional[str] = None
    duration_seconds: Optional[float] = None
    width: Optional[int] = None
    height: Optional[int] = None
    has_audio_track: Optional[bool] = None
    sampled_frame_ids: list[str] = Field(default_factory=list)
    extracted_audio_id: Optional[str] = None
    movement_behavior_summary: dict[str, Any] = Field(default_factory=dict)
    frame_species_predictions: list[dict[str, Any]] = Field(default_factory=list)
    error: Optional[str] = None


class TextObservationEvidence(BaseModel):
    evidence_id: str
    raw_text: str = ""
    voice_transcript: Optional[str] = None
    extracted_clues: dict[str, Any] = Field(default_factory=dict)
    verification_status: Literal["unverified_user_claim"] = "unverified_user_claim"


class LocationContext(BaseModel):
    latitude: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    manual_location: Optional[str] = None
    privacy_masked: bool = False
    matched_habitat: Optional[dict[str, Any]] = None
    geographical_context: dict[str, Any] = Field(default_factory=dict)
    climate_context: dict[str, Any] = Field(default_factory=dict)


class SpeciesCandidate(BaseModel):
    common_name: str
    scientific_name: Optional[str] = None
    taxon_group: str = "Unknown"
    identification_confidence: float = Field(ge=0.0, le=1.0)
    supporting_modalities: list[str] = Field(default_factory=list)
    supporting_evidence: list[dict[str, Any]] = Field(default_factory=list)
    contradictory_evidence: list[dict[str, Any]] = Field(default_factory=list)
    similar_species: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)


class ModalityFusionSummary(BaseModel):
    agreement_status: AgreementLevel
    agreement_score: float = Field(ge=0.0, le=1.0)
    contradictions: list[dict[str, Any]] = Field(default_factory=list)
    per_modality_top_predictions: dict[str, Any] = Field(default_factory=dict)
    fusion_notes: list[str] = Field(default_factory=list)


class EvidenceBundle(BaseModel):
    images: list[ImageEvidenceItem] = Field(default_factory=list)
    audio: list[AudioEvidenceItem] = Field(default_factory=list)
    videos: list[VideoEvidenceItem] = Field(default_factory=list)
    text_description: str = ""
    text_evidence: Optional[TextObservationEvidence] = None


class UnifiedObservation(BaseModel):
    observation_id: str
    input_modalities: list[str] = Field(default_factory=list)
    evidence: EvidenceBundle = Field(default_factory=EvidenceBundle)
    species_candidates: list[SpeciesCandidate] = Field(default_factory=list)
    fusion_summary: Optional[ModalityFusionSummary] = None
    location: LocationContext = Field(default_factory=LocationContext)
    timestamp: datetime
    metadata: dict[str, Any] = Field(default_factory=dict)
    processing_status: Literal["queued", "processing", "completed", "partial", "failed"] = "queued"


class AgentReport(BaseModel):
    model_config = ConfigDict(extra="ignore")

    agent_id: str
    agent_name: str
    role: str
    wave: Literal["A", "B", "C"]
    status: AgentStatus = "waiting"
    progress: int = Field(default=0, ge=0, le=100)
    findings: dict[str, Any] = Field(default_factory=dict)
    summary: str = ""
    confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    supporting_evidence_ids: list[str] = Field(default_factory=list)
    source_references: list[dict[str, Any]] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    execution_ms: int = 0
    provider_mode: str = "deterministic_local"
    error: Optional[str] = None


class MasterCoordinatorReport(BaseModel):
    observation_id: str
    generated_at: datetime
    final_species_assessment: dict[str, Any]
    scientific_identification: dict[str, Any]
    inconclusive: bool
    evidence_quality: dict[str, Any]
    modality_agreement: dict[str, Any]
    habitat_analysis: dict[str, Any]
    geographical_validation: dict[str, Any]
    behavior_analysis: dict[str, Any]
    conservation_status: dict[str, Any]
    threat_assessment: dict[str, Any]
    ecological_importance: dict[str, Any]
    risk_assessment: dict[str, Any]
    scientific_references: list[dict[str, Any]] = Field(default_factory=list)
    contradictions: list[dict[str, Any]] = Field(default_factory=list)
    uncertainties: list[str] = Field(default_factory=list)
    recommended_actions: list[str] = Field(default_factory=list)
    evidence_limitations: list[str] = Field(default_factory=list)
    claim_distinctions: dict[str, list[str]] = Field(default_factory=dict)


class MultimodalRunRecord(BaseModel):
    run_id: str
    created_at: datetime
    updated_at: datetime
    overall_status: Literal["queued", "processing", "completed", "partial", "failed"]
    progress_percent: int = Field(default=0, ge=0, le=100)
    observation: UnifiedObservation
    agents: list[AgentReport] = Field(default_factory=list)
    master_report: Optional[MasterCoordinatorReport] = None
    execution_logs: list[dict[str, Any]] = Field(default_factory=list)
    api_usage: dict[str, Any] = Field(default_factory=dict)
    errors: list[str] = Field(default_factory=list)
