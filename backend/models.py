"""SQLAlchemy ORM models for the Biodiversity Monitoring Platform."""

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from database import Base


def utcnow() -> datetime:
    """Return a timezone-aware UTC timestamp."""
    return datetime.now(timezone.utc)


class Habitat(Base):
    """Ecological habitat site where monitoring occurs."""

    __tablename__ = "habitats"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False, unique=True, index=True)
    category: Mapped[str] = mapped_column(String(50), nullable=False, index=True)  # forest, grassland, wetland, other
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    latitude: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    longitude: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    radius_km: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    significance_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)  # 0.0 to 1.0, nullable when unknown
    data_source: Mapped[str] = mapped_column(String(120), default="user_submitted", nullable=False)
    external_dataset_id: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    environmental_metadata: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    is_demo_data: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    observations: Mapped[list["Observation"]] = relationship("Observation", back_populates="habitat")


class Species(Base):
    """Catalog of known wildlife species."""

    __tablename__ = "species"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    common_name: Mapped[str] = mapped_column(String(120), nullable=False, unique=True, index=True)
    scientific_name: Mapped[str] = mapped_column(String(160), nullable=False, unique=True, index=True)
    taxon_group: Mapped[str] = mapped_column(String(60), nullable=False, index=True)  # bird, mammal, amphibian, etc.
    conservation_status: Mapped[str] = mapped_column(String(40), default="Unknown", nullable=False)
    typical_habitat: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_demo_data: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    detections: Mapped[list["Detection"]] = relationship("Detection", back_populates="species")
    observations: Mapped[list["Observation"]] = relationship("Observation", back_populates="primary_species")


class DiscoveryCluster(Base):
    """Cluster of recurring unfamiliar biological observations awaiting expert verification."""

    __tablename__ = "discovery_clusters"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    cluster_code: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    label: Mapped[str] = mapped_column(String(160), nullable=False)
    modality: Mapped[str] = mapped_column(String(30), default="mixed", nullable=False)  # audio, image, mixed
    status: Mapped[str] = mapped_column(String(40), default="pending_expert_review", nullable=False)
    observation_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    recurrence_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)  # 0.0 to 1.0
    similarity_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)  # 0.0 to 1.0
    centroid_embedding: Mapped[Optional[list]] = mapped_column(JSON, nullable=True)
    summary: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    algorithm: Mapped[str] = mapped_column(String(40), default="DBSCAN", nullable=False)
    is_demo_data: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    detections: Mapped[list["Detection"]] = relationship("Detection", back_populates="cluster")
    alerts: Mapped[list["Alert"]] = relationship("Alert", back_populates="cluster")


class Observation(Base):
    """Field monitoring event (audio recording, camera-trap image, or fused event)."""

    __tablename__ = "observations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    observation_code: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    observation_type: Mapped[str] = mapped_column(String(30), nullable=False, index=True)  # audio, image, fused
    status: Mapped[str] = mapped_column(String(40), nullable=False, index=True)  # known_species, unknown_candidate, environmental_noise, uncertain
    source_sensor_id: Mapped[Optional[str]] = mapped_column(String(80), nullable=True, index=True)
    event_group_id: Mapped[Optional[str]] = mapped_column(String(80), nullable=True, index=True)

    primary_species_id: Mapped[Optional[int]] = mapped_column(ForeignKey("species.id", ondelete="SET NULL"), nullable=True)
    habitat_id: Mapped[Optional[int]] = mapped_column(ForeignKey("habitats.id", ondelete="SET NULL"), nullable=True)

    latitude: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    longitude: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    overall_confidence: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    priority_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False, index=True)
    priority_category: Mapped[str] = mapped_column(String(30), default="low", nullable=False)
    priority_explanation: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    priority_factors: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)

    fusion_summary: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    environmental_context: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    is_demo_data: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_simulated_prediction: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    primary_species: Mapped[Optional["Species"]] = relationship("Species", back_populates="observations")
    habitat: Mapped[Optional["Habitat"]] = relationship("Habitat", back_populates="observations")
    media_files: Mapped[list["MediaFile"]] = relationship(
        "MediaFile", back_populates="observation", cascade="all, delete-orphan"
    )
    detections: Mapped[list["Detection"]] = relationship(
        "Detection", back_populates="observation", cascade="all, delete-orphan"
    )
    alerts: Mapped[list["Alert"]] = relationship(
        "Alert", back_populates="observation", cascade="all, delete-orphan"
    )


class MediaFile(Base):
    """Uploaded audio recordings, camera-trap images, and generated spectrogram artifacts."""

    __tablename__ = "media_files"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    observation_id: Mapped[int] = mapped_column(ForeignKey("observations.id", ondelete="CASCADE"), nullable=False, index=True)
    media_type: Mapped[str] = mapped_column(String(30), nullable=False)  # audio, image, spectrogram
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    stored_path: Mapped[str] = mapped_column(String(500), nullable=False)
    public_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    content_type: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    file_size_bytes: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    file_metadata: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    observation: Mapped["Observation"] = relationship("Observation", back_populates="media_files")


class Detection(Base):
    """Individual model detection produced from an audio recording or camera-trap image."""

    __tablename__ = "detections"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    observation_id: Mapped[int] = mapped_column(ForeignKey("observations.id", ondelete="CASCADE"), nullable=False, index=True)
    species_id: Mapped[Optional[int]] = mapped_column(ForeignKey("species.id", ondelete="SET NULL"), nullable=True)
    cluster_id: Mapped[Optional[int]] = mapped_column(ForeignKey("discovery_clusters.id", ondelete="SET NULL"), nullable=True)

    modality: Mapped[str] = mapped_column(String(20), nullable=False, index=True)  # audio, image
    predicted_label: Mapped[str] = mapped_column(String(160), nullable=False)
    signal_class: Mapped[str] = mapped_column(String(40), nullable=False, index=True)  # biological, environmental_noise, uncertain
    confidence: Mapped[float] = mapped_column(Float, nullable=False)
    is_unknown_candidate: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    requires_expert_review: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    alternative_predictions: Mapped[Optional[list]] = mapped_column(JSON, nullable=True)
    bounding_box: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)  # {x_min, y_min, x_max, y_max}
    features_summary: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    embedding: Mapped[Optional[list]] = mapped_column(JSON, nullable=True)

    model_name: Mapped[str] = mapped_column(String(120), nullable=False)
    model_version: Mapped[str] = mapped_column(String(60), default="demo-1.0", nullable=False)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    observation: Mapped["Observation"] = relationship("Observation", back_populates="detections")
    species: Mapped[Optional["Species"]] = relationship("Species", back_populates="detections")
    cluster: Mapped[Optional["DiscoveryCluster"]] = relationship("DiscoveryCluster", back_populates="detections")


class Alert(Base):
    """High-priority researcher alert triggered by uncertain or recurring observations."""

    __tablename__ = "alerts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    observation_id: Mapped[Optional[int]] = mapped_column(ForeignKey("observations.id", ondelete="CASCADE"), nullable=True, index=True)
    cluster_id: Mapped[Optional[int]] = mapped_column(ForeignKey("discovery_clusters.id", ondelete="SET NULL"), nullable=True, index=True)

    severity: Mapped[str] = mapped_column(String(20), nullable=False, index=True)  # low, medium, high, critical
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    alert_type: Mapped[str] = mapped_column(String(50), default="unknown_candidate", nullable=False)
    is_acknowledged: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_demo_data: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    observation: Mapped[Optional["Observation"]] = relationship("Observation", back_populates="alerts")
    cluster: Mapped[Optional["DiscoveryCluster"]] = relationship("DiscoveryCluster", back_populates="alerts")
