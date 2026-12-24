"""Adapter from the Canopy web API to the workspace Beyond the Canopy AI pipeline."""

from __future__ import annotations

import importlib.util
import tempfile
import sys
from functools import lru_cache
from pathlib import Path
from typing import Any

WORKSPACE_ROOT = Path(__file__).resolve().parents[3]


def is_external_pipeline_available() -> bool:
    """Return True only when the external Beyond the Canopy root main.py exists on disk."""
    return (WORKSPACE_ROOT / "main.py").is_file()


@lru_cache(maxsize=1)
def pipeline() -> Any:
    """Load the root AIML orchestrator under a distinct module name."""
    entry = WORKSPACE_ROOT / "main.py"
    if not entry.is_file():
        raise FileNotFoundError(f"External AIML pipeline entrypoint not found at {entry}")
    root = str(WORKSPACE_ROOT)
    if root not in sys.path:
        sys.path.insert(0, root)
    spec = importlib.util.spec_from_file_location("beyond_canopy_pipeline", entry)
    if spec is None or spec.loader is None:
        raise RuntimeError("Could not load the Beyond the Canopy AIML pipeline.")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def analyze_audio(path: Path, observation_id: str) -> dict[str, Any]:
    import numpy as np

    with tempfile.TemporaryDirectory(prefix="canopy_embedding_") as tmp_dir:
        embedding_path = Path(tmp_dir) / "embedding.npy"
        result = pipeline().analyze_audio_file(
            audio_path=path,
            observation_id=observation_id,
            extract_embeddings=True,
            save_json=False,
            strict_model=False,
            save_embeddings_path=embedding_path,
        )
        embedding = np.load(embedding_path).astype(float).tolist() if embedding_path.is_file() else []
    detections = result.get("detections", [])
    signal_class = (
        "environmental_noise" if result.get("review_status") == "rejected_noise"
        else "biological" if result.get("biological_signal") is True
        else "uncertain"
    )
    unknown = bool(result.get("unknown_candidate"))
    label = result.get("predicted_species") or (
        "Environmental Noise" if signal_class == "environmental_noise" else "Unidentified Biological Call"
    )
    alternatives = [
        {"label": d.get("common_name") or d.get("species", "Unidentified call"),
         "confidence": float(d.get("confidence") or 0)}
        for d in detections[1:]
    ]
    confidence = result.get("confidence")
    if confidence is None:
        confidence = float(detections[0].get("confidence", 0)) if detections else 0.0
    return {
        "predicted_label": label,
        "signal_class": signal_class,
        "confidence": float(confidence),
        "is_unknown_candidate": unknown,
        "requires_expert_review": result.get("review_status") != "auto_accepted",
        "alternatives": alternatives,
        "features": {"duration_seconds": result.get("audio_duration"),
                     "biological_signal": result.get("biological_signal"),
                     "novelty_score": result.get("novelty_score"),
                     "noise_type": result.get("noise_type"),
                     "explanation": result.get("explanation"),
                     "detections": detections},
        "spectrogram_path": result.get("spectrogram_path"),
        "embedding": embedding,
        "model_name": "BirdNET",
        "model_version": pipeline().get_detector().version,
        "is_simulated": False,
        "aiml_result": result,
    }


def analyze_image(path: Path, observation_id: str, *, latitude=None, longitude=None, habitat=None) -> dict[str, Any]:
    result = pipeline().analyze_image_file(
        image_path=path,
        observation_id=observation_id,
        latitude=latitude,
        longitude=longitude,
        habitat=habitat,
        allow_network_ecology=False,
        save_json=False,
    )
    detections = []
    for item in result.get("predictions", []):
        conf = float(item.get("confidence") or 0)
        label = item.get("label") or "Unidentified organism group"
        # BioCLIP's default prompts return organism groups, not species IDs.
        # Preserve that distinction and queue group-only results for review.
        is_unknown = bool(result.get("unknown_candidate")) or not result.get("predicted_species")
        label = result.get("predicted_species") or f"Unidentified {label.title()}"
        detections.append({
            "predicted_label": label,
            "signal_class": "biological" if result.get("organism_group") else "uncertain",
            "confidence": conf,
            "is_unknown_candidate": is_unknown,
            "requires_expert_review": result.get("review_status") != "auto_accepted",
            "bounding_box": None,
            "alternatives": [],
        })
    from PIL import Image
    with Image.open(path) as img:
        img.load()
        width, height, mode = img.size[0], img.size[1], img.mode

    return {
        "width": width,
        "height": height,
        "mode": mode,
        "detections": detections,
        "embedding": [],
        "model_name": "BioCLIP" if result.get("evidence", [{}])[0].get("model_available") else "BioCLIP (unavailable)",
        "model_version": "configured",
        "is_simulated": False,
        "model_available": bool(result.get("evidence", [{}])[0].get("model_available")),
        "aiml_result": result,
    }
