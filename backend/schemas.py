"""Pydantic request and response schemas for the Biodiversity Monitoring Platform."""

from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


class ORMBase(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --- Health ---
class HealthResponse(BaseModel):
    status: str
    service: str
    database: str
    timestamp: datetime


# --- Species ---
class SpeciesBase(BaseModel):
    common_name: str
    scientific_name: str
    taxon_group: str
    conservation_status: str = "Unknown"
    typical_habitat: Optional[str] = None
    description: Optional[str] = None


class SpeciesCreate(SpeciesBase):
    pass


class SpeciesResponse(SpeciesBase, ORMBase):
    id: int
    is_demo_data: bool
    created_at: datetime


# --- Habitats / Ecology ---
class HabitatCreate(BaseModel):
    name: str
    category: Literal["forest", "grassland", "wetland", "other"] = "other"
    description: Optional[str] = None
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    radius_km: Optional[float] = Field(default=None, gt=0)
    significance_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    data_source: str = "user_submitted"
    external_dataset_id: Optional[str] = None
    environmental_metadata: Optional[dict[str, Any]] = None


class HabitatResponse(ORMBase):
    id: int
    name: str
    category: str
    description: Optional[str]
    latitude: Optional[float]
    longitude: Optional[float]
    radius_km: Optional[float]
    significance_score: Optional[float]
    data_source: str
    external_dataset_id: Optional[str]
    environmental_metadata: Optional[dict[str, Any]]
    is_demo_data: bool
    created_at: datetime


class EcologicalContextRequest(BaseModel):
    observation_id: Optional[int] = None
    habitat_id: Optional[int] = None
    habitat_name: Optional[str] = None
    habitat_category: Literal["forest", "grassland", "wetland", "other"] = "other"
    latitude: float = Field(..., ge=-90, le=90)
    longitude: float = Field(..., ge=-180, le=180)
    observed_at: Optional[datetime] = None
    significance_score: Optional[float] = Field(
        default=None,
        ge=0.0,
        le=1.0,
        description="Optional ecological significance score if backed by reliable data; omit if unavailable.",
    )
    data_source: str = "user_submitted"
    external_dataset_id: Optional[str] = None
    environmental_context: Optional[dict[str, Any]] = None


class EcologicalContextResponse(BaseModel):
    habitat: HabitatResponse
    observation_id: Optional[int] = None
    latitude: float
    longitude: float
    observed_at: Optional[datetime] = None
    environmental_context: Optional[dict[str, Any]] = None
    data_completeness_note: str
    priority_recalculated: bool = False
    new_priority_score: Optional[float] = None


# --- Media & Detections ---
class MediaFileResponse(ORMBase):
    id: int
    media_type: str
    original_filename: str
    public_url: Optional[str]
    content_type: Optional[str]
    file_size_bytes: Optional[int]
    file_metadata: Optional[dict[str, Any]]
    created_at: datetime


class PredictionAlternative(BaseModel):
    label: str
    confidence: float


class BoundingBox(BaseModel):
    x_min: int
    y_min: int
    x_max: int
    y_max: int


class DetectionResponse(ORMBase):
    id: int
    observation_id: int
    species_id: Optional[int]
    cluster_id: Optional[int]
    modality: str
    predicted_label: str
    signal_class: str
    confidence: float
    is_unknown_candidate: bool
    requires_expert_review: bool
    alternative_predictions: Optional[list[dict[str, Any]]]
    bounding_box: Optional[dict[str, Any]]
    features_summary: Optional[dict[str, Any]]
    model_name: str
    model_version: str
    is_simulated: bool
    created_at: datetime


# --- Priority ---
class PriorityFactorDetail(BaseModel):
    weight: float
    raw_value: Optional[float]
    weighted_contribution: float
    evidence_available: bool
    note: str


class PriorityResult(BaseModel):
    priority_score: float
    priority_category: Literal["low", "medium", "high", "critical"]
    scoring_explanation: str
    factors: dict[str, PriorityFactorDetail]


# --- Observations ---
class ObservationResponse(ORMBase):
    id: int
    observation_code: str
    observation_type: str
    status: str
    source_sensor_id: Optional[str]
    event_group_id: Optional[str]
    primary_species_id: Optional[int]
    primary_species_name: Optional[str] = None
    habitat_id: Optional[int]
    habitat_name: Optional[str] = None
    habitat_category: Optional[str] = None
    latitude: Optional[float]
    longitude: Optional[float]
    observed_at: datetime
    overall_confidence: Optional[float]
    priority_score: float
    priority_category: str
    priority_explanation: Optional[str]
    priority_factors: Optional[dict[str, Any]]
    fusion_summary: Optional[dict[str, Any]]
    environmental_context: Optional[dict[str, Any]]
    notes: Optional[str]
    is_demo_data: bool
    is_simulated_prediction: bool
    created_at: datetime
    media_files: list[MediaFileResponse] = []
    detections: list[DetectionResponse] = []


# --- Audio Intelligence ---
class AudioAnalysisResponse(BaseModel):
    observation_id: int
    observation_code: str
    status: str
    signal_class: str
    predicted_species: str
    confidence: float
    confidence_percent: float
    is_unknown_candidate: bool
    requires_expert_review: bool
    alternative_predictions: list[PredictionAlternative]
    spectrogram_url: Optional[str]
    audio_features: dict[str, Any]
    model_name: str
    is_simulated_prediction: bool
    prediction_notice: str
    priority: PriorityResult
    detection: DetectionResponse


# --- Visual Intelligence ---
class ImageDetectionItem(BaseModel):
    detection_id: int
    predicted_label: str
    species_id: Optional[int] = None
    confidence: float
    confidence_percent: float
    bounding_box: Optional[BoundingBox] = None
    signal_class: str
    is_unknown_candidate: bool
    requires_expert_review: bool


class ImageAnalysisResponse(BaseModel):
    observation_id: int
    observation_code: str
    status: str
    image_width: int
    image_height: int
    image_url: Optional[str]
    detections: list[ImageDetectionItem]
    unknown_candidate_count: int
    model_name: str
    is_simulated_prediction: bool
    prediction_notice: str
    priority: PriorityResult


# --- Discovery Engine ---
class DiscoveryClusterResponse(ORMBase):
    id: int
    cluster_code: str
    label: str
    modality: str
    status: str
    observation_count: int
    recurrence_score: float
    similarity_score: float
    summary: Optional[str]
    algorithm: str
    is_demo_data: bool
    created_at: datetime
    updated_at: datetime
    detection_ids: list[int] = []
    observation_ids: list[int] = []


class RunClusteringRequest(BaseModel):
    eps: float = Field(default=0.45, gt=0.0, le=2.0)
    min_samples: int = Field(default=2, ge=2, le=20)
    modality: Optional[Literal["audio", "image"]] = None
    custom_embeddings: Optional[list[dict[str, Any]]] = Field(
        default=None,
        description="Optional list of {'detection_id': int, 'embedding': [float, ...]} to inject external embeddings before clustering.",
    )


class RunClusteringResponse(BaseModel):
    algorithm: str
    parameters: dict[str, Any]
    candidates_evaluated: int
    noise_points: int
    clusters_created_or_updated: int
    note: str
    clusters: list[DiscoveryClusterResponse]


class UnknownCandidateItem(BaseModel):
    detection_id: int
    observation_id: int
    observation_code: str
    modality: str
    predicted_label: str
    label_notice: str = "Unidentified biological candidate requiring expert verification"
    confidence: float
    confidence_percent: float
    cluster_id: Optional[int]
    cluster_code: Optional[str]
    latitude: Optional[float]
    longitude: Optional[float]
    habitat_category: Optional[str]
    observed_at: datetime
    priority_score: float
    priority_category: str
    is_demo_data: bool
    is_simulated: bool


# --- Evidence Fusion ---
class FusionRequest(BaseModel):
    audio_observation_id: int
    image_observation_id: int
    max_time_diff_minutes: int = Field(default=30, ge=1, le=1440)
    max_distance_meters: float = Field(default=250.0, gt=0.0, le=10000.0)
    require_matching_metadata: bool = True
    notes: Optional[str] = None


class FusionResponse(BaseModel):
    fused_observation_id: int
    fused_observation_code: str
    status: str
    metadata_match: dict[str, Any]
    agreement: str
    audio_prediction: dict[str, Any]
    image_prediction: dict[str, Any]
    combined_confidence: Optional[float]
    combined_confidence_method: str
    flagged_reason: Optional[str]
    priority: PriorityResult


# --- Alerts ---
class AlertResponse(ORMBase):
    id: int
    observation_id: Optional[int]
    cluster_id: Optional[int]
    severity: str
    title: str
    message: str
    alert_type: str
    is_acknowledged: bool
    is_demo_data: bool
    created_at: datetime


# --- Dashboard ---
class DashboardSummaryResponse(BaseModel):
    total_observations: int
    known_species_observations: int
    unique_known_species_count: int
    unknown_candidate_count: int
    environmental_noise_count: int
    uncertain_count: int
    active_cluster_count: int
    open_alert_count: int
    demo_observation_count: int
    real_upload_count: int
    habitat_breakdown: dict[str, int]
    status_breakdown: dict[str, int]
    data_notice: str


class LocationPoint(BaseModel):
    observation_id: int
    observation_code: str
    latitude: float
    longitude: float
    status: str
    observation_type: str
    predicted_label: str
    confidence: Optional[float]
    priority_score: float
    priority_category: str
    habitat_name: Optional[str]
    habitat_category: Optional[str]
    observed_at: datetime
    is_demo_data: bool
