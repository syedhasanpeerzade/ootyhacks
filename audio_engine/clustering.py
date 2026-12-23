"""Audio embedding similarity and HDBSCAN clustering interface.

Stage 6 module for Beyond the Canopy.

IMPORTANT HONESTY NOTE:
This module operates ONLY on learned audio embeddings (e.g., BirdNET embeddings).
It deliberately does NOT substitute handcrafted MFCC/spectral features and claim
they are equivalent to learned biological embeddings.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
from sklearn.cluster import HDBSCAN
from sklearn.neighbors import NearestNeighbors


class EmbeddingClusterer:
    """Nearest-neighbor novelty scoring and HDBSCAN clustering for learned embeddings."""

    def __init__(
        self,
        min_cluster_size: int = 3,
        min_samples: int = 2,
        metric: str = "cosine",
    ) -> None:
        self.min_cluster_size = min_cluster_size
        self.min_samples = min_samples
        self.metric = metric
        self._reference_ids: list[str] = []
        self._reference_embeddings: np.ndarray | None = None

    @property
    def has_reference_index(self) -> bool:
        return (
            self._reference_embeddings is not None
            and len(self._reference_embeddings) > 0
        )

    def fit_reference(self, observation_ids: list[str], embeddings: np.ndarray) -> None:
        """Store reference embeddings for nearest-neighbor novelty scoring."""
        arr = np.asarray(embeddings, dtype=np.float32)
        if arr.ndim != 2 or arr.shape[0] != len(observation_ids):
            raise ValueError(
                "embeddings must be a 2D array with the same number of rows as observation_ids."
            )
        if not np.isfinite(arr).all():
            raise ValueError("embeddings contain NaN or Inf values.")
        self._reference_ids = list(observation_ids)
        self._reference_embeddings = arr

    def compute_novelty_score(self, query_embedding: np.ndarray | None) -> float | None:
        """Return nearest-neighbor cosine distance in [0, 1], or None if unavailable.

        - 0.0 means identical direction to a known reference embedding.
        - Higher values indicate lower similarity (more unfamiliar relative to the index).
        """
        if query_embedding is None or not self.has_reference_index:
            return None

        assert self._reference_embeddings is not None
        q = np.asarray(query_embedding, dtype=np.float32).reshape(1, -1)
        if q.shape[1] != self._reference_embeddings.shape[1]:
            raise ValueError(
                f"Embedding dimension mismatch: query={q.shape[1]}, "
                f"reference={self._reference_embeddings.shape[1]}"
            )
        if not np.isfinite(q).all():
            return None

        nn = NearestNeighbors(n_neighbors=1, metric=self.metric)
        nn.fit(self._reference_embeddings)
        distances, _ = nn.kneighbors(q)
        # Cosine distance lies in [0, 2]; clip to [0, 1] when non-negative embeddings occur,
        # otherwise normalize [0, 2] -> [0, 1] for consistent novelty scoring.
        raw_dist = float(distances[0, 0])
        if self.metric == "cosine":
            return round(max(0.0, min(1.0, raw_dist / 2.0 if raw_dist > 1.0 else raw_dist)), 4)
        return round(raw_dist, 4)

    def cluster_observations(
        self,
        observation_ids: list[str],
        embeddings: np.ndarray,
        output_json_path: str | Path | None = None,
    ) -> dict[str, Any]:
        """Group recurring unfamiliar observations using scikit-learn's built-in HDBSCAN.

        Label -1 denotes unclustered/outlier observations (HDBSCAN noise points).
        """
        arr = np.asarray(embeddings, dtype=np.float32)
        if arr.ndim != 2 or arr.shape[0] != len(observation_ids):
            raise ValueError(
                "embeddings must be a 2D array matching len(observation_ids)."
            )

        if len(observation_ids) < self.min_cluster_size:
            result = {
                "status": "insufficient_samples",
                "message": (
                    f"Need at least {self.min_cluster_size} embeddings to form clusters "
                    f"(received {len(observation_ids)})."
                ),
                "cluster_count": 0,
                "assignments": [
                    {"observation_id": oid, "cluster_id": -1} for oid in observation_ids
                ],
            }
        else:
            # L2-normalize vectors so Euclidean HDBSCAN aligns with cosine geometry
            # (scikit-learn HDBSCAN works reliably on normalized vectors without precomputed quirks).
            norms = np.linalg.norm(arr, axis=1, keepdims=True)
            norms = np.where(norms == 0, 1.0, norms)
            normed = arr / norms

            clusterer = HDBSCAN(
                min_cluster_size=self.min_cluster_size,
                min_samples=self.min_samples,
                metric="euclidean",
            )
            labels = clusterer.fit_predict(normed)
            unique_clusters = sorted(int(c) for c in set(labels) if c != -1)

            result = {
                "status": "ok",
                "method": "sklearn.cluster.HDBSCAN (L2-normalized embeddings)",
                "cluster_count": len(unique_clusters),
                "outlier_count": int(np.sum(labels == -1)),
                "assignments": [
                    {"observation_id": oid, "cluster_id": int(lbl)}
                    for oid, lbl in zip(observation_ids, labels)
                ],
            }

        if output_json_path is not None:
            out_path = Path(output_json_path)
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_path.write_text(json.dumps(result, indent=2), encoding="utf-8")

        return result
