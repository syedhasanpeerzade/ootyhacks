"""Unknown biological candidate discovery and clustering endpoints."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, joinedload

from database import get_db
from models import Detection, DiscoveryCluster, Observation
from schemas import (
    DiscoveryClusterResponse,
    RunClusteringRequest,
    RunClusteringResponse,
    UnknownCandidateItem,
)
from services.discovery_service import run_unknown_clustering

router = APIRouter(prefix="/discoveries", tags=["Unknown Discovery Engine"])


def _serialize_cluster(cluster: DiscoveryCluster) -> DiscoveryClusterResponse:
    det_ids = [d.id for d in cluster.detections]
    obs_ids = sorted({d.observation_id for d in cluster.detections})
    return DiscoveryClusterResponse(
        id=cluster.id,
        cluster_code=cluster.cluster_code,
        label=cluster.label,
        modality=cluster.modality,
        status=cluster.status,
        observation_count=cluster.observation_count,
        recurrence_score=cluster.recurrence_score,
        similarity_score=cluster.similarity_score,
        summary=cluster.summary,
        algorithm=cluster.algorithm,
        is_demo_data=cluster.is_demo_data,
        created_at=cluster.created_at,
        updated_at=cluster.updated_at,
        detection_ids=det_ids,
        observation_ids=obs_ids,
    )


@router.get("/unknown", response_model=list[UnknownCandidateItem])
def list_unknown_candidates(db: Session = Depends(get_db)) -> list[UnknownCandidateItem]:
    """List unidentified biological candidates (environmental noise strictly excluded)."""
    detections = (
        db.query(Detection)
        .options(
            joinedload(Detection.observation).joinedload(Observation.habitat),
            joinedload(Detection.cluster),
        )
        .filter(
            Detection.is_unknown_candidate.is_(True),
            Detection.signal_class != "environmental_noise",
        )
        .order_by(Detection.created_at.desc())
        .all()
    )
    items: list[UnknownCandidateItem] = []
    for det in detections:
        obs = det.observation
        items.append(
            UnknownCandidateItem(
                detection_id=det.id,
                observation_id=obs.id,
                observation_code=obs.observation_code,
                modality=det.modality,
                predicted_label=det.predicted_label,
                confidence=round(det.confidence, 4),
                confidence_percent=round(det.confidence * 100.0, 1),
                cluster_id=det.cluster_id,
                cluster_code=det.cluster.cluster_code if det.cluster else None,
                latitude=obs.latitude,
                longitude=obs.longitude,
                habitat_category=obs.habitat.category if obs.habitat else None,
                observed_at=obs.observed_at,
                priority_score=obs.priority_score,
                priority_category=obs.priority_category,
                is_demo_data=obs.is_demo_data,
                is_simulated=det.is_simulated,
            )
        )
    return items


@router.get("/clusters", response_model=list[DiscoveryClusterResponse])
def list_discovery_clusters(db: Session = Depends(get_db)) -> list[DiscoveryClusterResponse]:
    """List all stored discovery clusters of unfamiliar observations."""
    clusters = (
        db.query(DiscoveryCluster)
        .options(joinedload(DiscoveryCluster.detections))
        .order_by(DiscoveryCluster.recurrence_score.desc(), DiscoveryCluster.created_at.desc())
        .all()
    )
    return [_serialize_cluster(c) for c in clusters]


@router.post("/cluster", response_model=RunClusteringResponse)
def cluster_unknown_observations(
    payload: RunClusteringRequest,
    db: Session = Depends(get_db),
) -> RunClusteringResponse:
    """Run DBSCAN clustering over unidentified biological candidate embeddings."""
    result = run_unknown_clustering(
        db,
        eps=payload.eps,
        min_samples=payload.min_samples,
        modality=payload.modality,
        custom_embeddings=payload.custom_embeddings,
    )
    return RunClusteringResponse(
        algorithm=result["algorithm"],
        parameters=result["parameters"],
        candidates_evaluated=result["candidates_evaluated"],
        noise_points=result["noise_points"],
        clusters_created_or_updated=result["clusters_created_or_updated"],
        note=result["note"],
        clusters=[_serialize_cluster(c) for c in result["clusters"]],
    )
