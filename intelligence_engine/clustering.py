"""Clustering module for grouping recurring unfamiliar biological observations.

Supports both `sklearn.cluster.HDBSCAN` and `sklearn.cluster.DBSCAN` on
L2-normalized **learned** embeddings (BirdNET audio or BioCLIP image).
Computes silhouette score only when >= 2 non-noise clusters exist.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Literal

import numpy as np
from sklearn.cluster import DBSCAN, HDBSCAN
from sklearn.metrics import silhouette_score

from intelligence_engine.similarity import l2_normalize


def cluster_embeddings(
    observation_ids: list[str],
    embeddings: np.ndarray,
    method: Literal["hdbscan", "dbscan"] = "hdbscan",
    min_cluster_size: int = 3,
    min_samples: int = 2,
    eps: float = 0.35,
    output_json_path: str | Path | None = None,
) -> dict[str, Any]:
    """Cluster L2-normalized learned embeddings and save JSON results if requested."""
    arr = np.asarray(embeddings, dtype=np.float32)
    if arr.ndim != 2 or arr.shape[0] != len(observation_ids):
        raise ValueError("embeddings must be 2D with rows matching len(observation_ids).")
    if not np.isfinite(arr).all():
        raise ValueError("embeddings contain NaN or Inf values.")

    if len(observation_ids) < min_cluster_size:
        result: dict[str, Any] = {
            "status": "insufficient_samples",
            "method": method,
            "cluster_count": 0,
            "outlier_count": len(observation_ids),
            "silhouette_score": None,
            "assignments": [
                {"observation_id": oid, "cluster_id": -1} for oid in observation_ids
            ],
        }
    else:
        normed = l2_normalize(arr)
        if method == "dbscan":
            model = DBSCAN(eps=eps, min_samples=min_samples, metric="euclidean")
        else:
            model = HDBSCAN(
                min_cluster_size=min_cluster_size,
                min_samples=min_samples,
                metric="euclidean",
            )
        labels = model.fit_predict(normed)
        unique_clusters = sorted(int(c) for c in set(labels) if c != -1)

        # Compute real silhouette score only when >= 2 clusters exist among non-outlier points.
        sil: float | None = None
        valid_mask = labels != -1
        if len(unique_clusters) >= 2 and int(np.sum(valid_mask)) > len(unique_clusters):
            sil = round(float(silhouette_score(normed[valid_mask], labels[valid_mask])), 4)

        result = {
            "status": "ok",
            "method": f"sklearn.cluster.{method.upper()} (L2-normalized embeddings)",
            "cluster_count": len(unique_clusters),
            "outlier_count": int(np.sum(labels == -1)),
            "silhouette_score": sil,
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
