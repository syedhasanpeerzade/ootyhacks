"""Unknown biological candidate discovery and DBSCAN clustering service."""

import uuid
from typing import Any, Optional

import numpy as np
from sqlalchemy.orm import Session

try:
    from sklearn.cluster import DBSCAN as SKLEARN_DBSCAN  # type: ignore

    HAS_SKLEARN_DBSCAN = True
except Exception:
    SKLEARN_DBSCAN = None
    HAS_SKLEARN_DBSCAN = False

from models import Alert, Detection, DiscoveryCluster, Observation
from services.priority_service import apply_priority_to_observation


def _numpy_dbscan(X: np.ndarray, eps: float, min_samples: int) -> np.ndarray:
    """Exact pure-NumPy DBSCAN fallback used if scikit-learn Cython extensions are blocked."""
    n = len(X)
    labels = np.full(n, -1, dtype=int)
    visited = np.zeros(n, dtype=bool)
    diff = X[:, None, :] - X[None, :, :]
    dist_matrix = np.sqrt(np.sum(diff * diff, axis=2))
    cluster_id = 0

    for idx in range(n):
        if visited[idx]:
            continue
        visited[idx] = True
        neighbors = list(np.where(dist_matrix[idx] <= eps)[0])
        if len(neighbors) < min_samples:
            continue
        labels[idx] = cluster_id
        queue = list(neighbors)
        q_idx = 0
        while q_idx < len(queue):
            pt = queue[q_idx]
            q_idx += 1
            if not visited[pt]:
                visited[pt] = True
                pt_neighbors = list(np.where(dist_matrix[pt] <= eps)[0])
                if len(pt_neighbors) >= min_samples:
                    for nb in pt_neighbors:
                        if nb not in queue:
                            queue.append(nb)
            if labels[pt] == -1:
                labels[pt] = cluster_id
        cluster_id += 1
    return labels


def _average_cosine_similarity(vectors: np.ndarray) -> float:
    """Compute average pairwise cosine similarity within a cluster (0.0 to 1.0)."""
    if len(vectors) < 2:
        return 1.0
    norms = np.linalg.norm(vectors, axis=1, keepdims=True)
    safe_norms = np.where(norms > 1e-8, norms, 1.0)
    normalized = vectors / safe_norms
    sim_matrix = np.clip(normalized @ normalized.T, -1.0, 1.0)
    triu_idx = np.triu_indices(len(vectors), k=1)
    if len(triu_idx[0]) == 0:
        return 1.0
    avg_cos = float(np.mean(sim_matrix[triu_idx]))
    # Map [-1, 1] -> [0, 1]
    return round(max(0.0, min(1.0, (avg_cos + 1.0) / 2.0)), 4)


def run_unknown_clustering(
    db: Session,
    eps: float = 0.45,
    min_samples: int = 2,
    modality: Optional[str] = None,
    custom_embeddings: Optional[list[dict[str, Any]]] = None,
) -> dict[str, Any]:
    """Cluster low-confidence biological detections using DBSCAN.

    Environmental noise detections are strictly excluded from clustering.
    """
    # Optional external embedding injection for model adapter extensibility.
    if custom_embeddings:
        for item in custom_embeddings:
            det_id = item.get("detection_id")
            emb = item.get("embedding")
            if det_id is not None and isinstance(emb, list) and emb:
                det = db.get(Detection, int(det_id))
                if det is not None and det.signal_class != "environmental_noise":
                    det.embedding = [float(v) for v in emb]
                    db.add(det)
        db.flush()

    query = db.query(Detection).filter(
        Detection.is_unknown_candidate.is_(True),
        Detection.signal_class != "environmental_noise",
    )
    if modality in {"audio", "image"}:
        query = query.filter(Detection.modality == modality)

    candidates = [d for d in query.all() if d.embedding and len(d.embedding) > 0]
    if len(candidates) < min_samples:
        return {
            "algorithm": "DBSCAN",
            "parameters": {"eps": eps, "min_samples": min_samples, "modality": modality},
            "candidates_evaluated": len(candidates),
            "noise_points": len(candidates),
            "clusters_created_or_updated": 0,
            "note": (
                f"Insufficient unidentified biological candidates with embeddings "
                f"({len(candidates)} found, min_samples={min_samples})."
            ),
            "clusters": [],
        }

    # Group by embedding dimensionality to avoid invalid matrix shapes.
    max_dim = max(len(d.embedding) for d in candidates)
    aligned = []
    for d in candidates:
        vec = list(d.embedding)
        if len(vec) < max_dim:
            vec = vec + [0.0] * (max_dim - len(vec))
        aligned.append(vec[:max_dim])

    X = np.array(aligned, dtype=np.float32)
    if HAS_SKLEARN_DBSCAN and SKLEARN_DBSCAN is not None:
        labels = SKLEARN_DBSCAN(eps=eps, min_samples=min_samples, metric="euclidean").fit_predict(X)
        algo_label = "DBSCAN"
    else:
        labels = _numpy_dbscan(X, eps=eps, min_samples=min_samples)
        algo_label = "DBSCAN (numpy_fallback)"

    cluster_buckets: dict[int, list[tuple[Detection, np.ndarray]]] = {}
    noise_count = 0
    for det, vec, lbl in zip(candidates, X, labels):
        if lbl == -1:
            noise_count += 1
            continue
        cluster_buckets.setdefault(int(lbl), []).append((det, vec))

    saved_clusters: list[DiscoveryCluster] = []
    for lbl_idx, members in sorted(cluster_buckets.items()):
        dets = [m[0] for m in members]
        vecs = np.vstack([m[1] for m in members])
        modalities = sorted({d.modality for d in dets})
        cluster_modality = modalities[0] if len(modalities) == 1 else "mixed"
        similarity = _average_cosine_similarity(vecs)
        recurrence = round(min(1.0, len(dets) / 5.0), 4)
        centroid = [round(float(v), 5) for v in np.mean(vecs, axis=0).tolist()]

        cluster_code = f"CLU-{uuid.uuid4().hex[:6].upper()}"
        cluster = DiscoveryCluster(
            cluster_code=cluster_code,
            label=f"Unidentified {cluster_modality.title()} Candidate Group {lbl_idx + 1}",
            modality=cluster_modality,
            status="pending_expert_review",
            observation_count=len({d.observation_id for d in dets}),
            recurrence_score=recurrence,
            similarity_score=similarity,
            centroid_embedding=centroid,
            summary=(
                f"Cluster of {len(dets)} recurring unidentified biological detection(s) "
                f"(avg similarity={similarity:.2f}). Requires expert verification; "
                f"not confirmed as a newly discovered species."
            ),
            algorithm=algo_label,
            is_demo_data=all(d.is_simulated for d in dets),
        )
        db.add(cluster)
        db.flush()

        affected_obs_ids: set[int] = set()
        for det in dets:
            det.cluster_id = cluster.id
            db.add(det)
            affected_obs_ids.add(det.observation_id)

        for obs_id in affected_obs_ids:
            obs = db.get(Observation, obs_id)
            if obs is not None:
                apply_priority_to_observation(db, obs)

        # Create researcher alert for recurring clusters (>=2 detections).
        alert = Alert(
            observation_id=next(iter(affected_obs_ids)) if affected_obs_ids else None,
            cluster_id=cluster.id,
            severity="high" if len(dets) >= 3 else "medium",
            title=f"Recurring Unidentified Candidate Cluster ({cluster.cluster_code})",
            message=(
                f"Grouped {len(dets)} similar unidentified biological detection(s) "
                f"with average similarity {similarity:.2f}. Expert verification recommended."
            ),
            alert_type="recurring_cluster",
            is_demo_data=cluster.is_demo_data,
        )
        db.add(alert)
        saved_clusters.append(cluster)

    db.commit()
    for c in saved_clusters:
        db.refresh(c)

    return {
        "algorithm": algo_label,
        "parameters": {"eps": eps, "min_samples": min_samples, "modality": modality},
        "candidates_evaluated": len(candidates),
        "noise_points": noise_count,
        "clusters_created_or_updated": len(saved_clusters),
        "note": "Clusters group unidentified biological candidates requiring expert verification (not confirmed new species).",
        "clusters": saved_clusters,
    }
