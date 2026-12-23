"""Embedding similarity, class prototypes, and held-out threshold calibration.

Operates on L2-normalized learned embeddings (BirdNET audio or BioCLIP image).
Provides:
  - cosine_similarity / cosine_distance
  - nearest_neighbors lookup
  - Class prototype construction (mean normalized vector per known class)
  - Empirical threshold calibration using deliberately held-out known species
    (tests open-set rejection, NOT discovery of species new to science).
"""

from __future__ import annotations

from typing import Any

import numpy as np
from sklearn.metrics import roc_auc_score


def l2_normalize(vectors: np.ndarray) -> np.ndarray:
    arr = np.asarray(vectors, dtype=np.float32)
    if arr.ndim == 1:
        norm = float(np.linalg.norm(arr))
        return arr / norm if norm > 0 else arr
    norms = np.linalg.norm(arr, axis=1, keepdims=True)
    norms = np.where(norms == 0, 1.0, norms)
    return arr / norms


def cosine_similarity(a: np.ndarray, b: np.ndarray) -> float:
    va = l2_normalize(a.reshape(-1))
    vb = l2_normalize(b.reshape(-1))
    return float(np.clip(np.dot(va, vb), -1.0, 1.0))


def cosine_distance(a: np.ndarray, b: np.ndarray) -> float:
    """Return cosine distance in [0, 1] (normalized from [0, 2] when negative)."""
    raw = 1.0 - cosine_similarity(a, b)
    return round(float(max(0.0, min(1.0, raw / 2.0 if raw > 1.0 else raw))), 4)


def build_class_prototypes(
    embeddings: np.ndarray,
    labels: list[str],
) -> dict[str, np.ndarray]:
    """Compute one L2-normalized prototype vector per known class label."""
    arr = l2_normalize(np.asarray(embeddings, dtype=np.float32))
    if arr.ndim != 2 or arr.shape[0] != len(labels):
        raise ValueError("embeddings must be 2D and match len(labels).")

    grouped: dict[str, list[np.ndarray]] = {}
    for vec, lbl in zip(arr, labels):
        grouped.setdefault(str(lbl), []).append(vec)

    prototypes: dict[str, np.ndarray] = {}
    for lbl, vecs in grouped.items():
        mean_vec = np.mean(np.stack(vecs, axis=0), axis=0)
        prototypes[lbl] = l2_normalize(mean_vec)
    return prototypes


def compare_against_prototypes(
    query_embedding: np.ndarray,
    prototypes: dict[str, np.ndarray],
    top_k: int = 3,
) -> dict[str, Any]:
    """Compare a query embedding against known class prototypes."""
    if not prototypes:
        return {"nearest_class": None, "nearest_distance": None, "matches": []}

    matches = []
    for cls_name, proto in prototypes.items():
        dist = cosine_distance(query_embedding, proto)
        sim = round(cosine_similarity(query_embedding, proto), 4)
        matches.append({"class": cls_name, "similarity": sim, "distance": dist})

    matches.sort(key=lambda m: m["distance"])
    return {
        "nearest_class": matches[0]["class"],
        "nearest_distance": matches[0]["distance"],
        "matches": matches[:top_k],
    }


def calibrate_rejection_threshold(
    known_distances: list[float] | np.ndarray,
    held_out_unknown_distances: list[float] | np.ndarray,
) -> dict[str, Any]:
    """Calibrate an open-set rejection threshold from real validation distances.

    Uses Youden's J statistic (max TPR - FPR) across candidate distance thresholds
    where label 0 = known class, label 1 = deliberately held-out unfamiliar class.
    Never fabricates metrics when either set is empty.
    """
    k_arr = np.asarray(known_distances, dtype=np.float32)
    u_arr = np.asarray(held_out_unknown_distances, dtype=np.float32)

    if k_arr.size < 2 or u_arr.size < 2:
        return {
            "status": "insufficient_data",
            "message": "Need at least 2 known and 2 held-out unknown distances to calibrate.",
            "recommended_threshold": None,
            "auroc": None,
            "tpr": None,
            "fpr": None,
        }

    y_true = np.concatenate([np.zeros(k_arr.size), np.ones(u_arr.size)])
    scores = np.concatenate([k_arr, u_arr])
    auroc = float(roc_auc_score(y_true, scores))

    candidates = np.unique(np.round(scores, 4))
    best_j = -1.0
    best_thr = float(np.median(scores))
    best_tpr = 0.0
    best_fpr = 0.0

    for thr in candidates:
        tpr = float(np.mean(u_arr >= thr))
        fpr = float(np.mean(k_arr >= thr))
        j = tpr - fpr
        if j > best_j:
            best_j = j
            best_thr = float(thr)
            best_tpr = tpr
            best_fpr = fpr

    return {
        "status": "ok",
        "recommended_threshold": round(best_thr, 4),
        "auroc": round(auroc, 4),
        "tpr": round(best_tpr, 4),
        "fpr": round(best_fpr, 4),
        "n_known": int(k_arr.size),
        "n_held_out_unknown": int(u_arr.size),
        "note": (
            "Threshold calibrated on deliberately held-out known species to test open-set "
            "rejection; this does NOT prove discovery of a species new to science."
        ),
    }
