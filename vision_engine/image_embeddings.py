"""Visual embedding extraction interface for biological similarity & novelty detection.

IMPORTANT HONESTY NOTE:
Uses learned BioCLIP visual embeddings when `torch` and `open_clip_torch` are installed.
Deliberately refuses to substitute handcrafted color histograms/texture vectors and
claim they are equivalent to learned biological embeddings.
"""

from __future__ import annotations

from typing import Any

import numpy as np
from PIL import Image

from vision_engine.organism_detection import (
    BioCLIPOrganismDetector,
    VisionInferenceError,
    get_vision_detector,
)


def extract_image_embedding(
    image: Image.Image,
    detector: BioCLIPOrganismDetector | None = None,
) -> dict[str, Any]:
    """Extract an L2-normalized BioCLIP visual embedding if available."""
    active = detector or get_vision_detector()
    if not active.dependencies_installed():
        return {
            "available": False,
            "model": active.model_id,
            "embedding_dim": None,
            "embedding": None,
            "error": "BioCLIP dependencies (`torch`/`open_clip_torch`) are not installed.",
        }

    try:
        active.load_model()
        import torch

        tensor = active._preprocess(image).unsqueeze(0).to(active._device)
        with torch.no_grad():
            feat = active._model.encode_image(tensor)
            feat = feat / feat.norm(dim=-1, keepdim=True)
            vec = feat[0].cpu().numpy().astype(np.float32)

        return {
            "available": True,
            "model": active.model_id,
            "embedding_dim": int(vec.shape[0]),
            "embedding": vec,
            "error": None,
        }
    except (VisionInferenceError, Exception) as exc:
        return {
            "available": False,
            "model": active.model_id,
            "embedding_dim": None,
            "embedding": None,
            "error": str(exc),
        }
