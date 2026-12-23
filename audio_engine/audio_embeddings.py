"""Audio embedding extraction helper.

Wraps the real pretrained BirdNET encoder (`model.encode()`).
IMPORTANT:
- BirdNET embeddings are learned bioacoustic representations trained primarily
  on birds (not all mammals, amphibians, or insects equally).
- This module NEVER substitutes handcrafted MFCC/spectral features and calls
  them learned biological embeddings.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from audio_engine.species_detection import BirdNETDetector, BirdNETInferenceError, get_detector


def extract_audio_embeddings(
    file_path: str | Path,
    detector: BirdNETDetector | None = None,
    overlap_duration_s: float = 0.0,
) -> dict[str, Any]:
    """Return learned audio embeddings from the configured BirdNET model.

    Returns:
      {
        "available": bool,
        "model": str,
        "embedding_dim": int | None,
        "mean_embedding": np.ndarray | None,
        "segment_embeddings": np.ndarray | None,
        "error": str | None,
      }
    """
    active = detector or get_detector()
    model_name = f"BirdNET-v{active.version}-{active.backend}-{active.precision}"
    try:
        enc = active.encode(file_path, overlap_duration_s=overlap_duration_s)
        mean_emb = enc.get("mean_embedding")
        return {
            "available": mean_emb is not None,
            "model": model_name,
            "embedding_dim": enc.get("embedding_dim"),
            "mean_embedding": mean_emb,
            "segment_embeddings": enc.get("segment_embeddings"),
            "error": None if mean_emb is not None else "No valid audio segments produced embeddings.",
        }
    except BirdNETInferenceError as exc:
        return {
            "available": False,
            "model": model_name,
            "embedding_dim": None,
            "mean_embedding": None,
            "segment_embeddings": None,
            "error": str(exc),
        }
