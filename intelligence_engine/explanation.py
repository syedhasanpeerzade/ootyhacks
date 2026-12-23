"""Evidence-based explanation builder for image and multimodal observations."""

from __future__ import annotations

from typing import Any


def build_image_explanation(
    *,
    quality: dict[str, Any],
    vision_result: dict[str, Any],
    decision: dict[str, Any],
    eco_context: dict[str, Any],
) -> str:
    """Summarize actual image quality, model status, novelty, and ecological evidence."""
    parts: list[str] = []

    if vision_result.get("model_available"):
        group = vision_result.get("organism_group")
        species = vision_result.get("predicted_species")
        conf = vision_result.get("confidence")
        if species:
            parts.append(f"Image model suggested '{species}' (confidence {conf:.2f}).")
        elif group:
            parts.append(f"Image screened as broad group '{group}' (confidence {conf:.2f}).")
    else:
        parts.append(vision_result.get("note") or "Vision recognition model unavailable.")

    for w in quality.get("warnings", []):
        parts.append(w)

    for r in decision.get("reasons", []):
        if r not in parts:
            parts.append(r)

    eco_plaus = eco_context.get("ecological_plausibility")
    if eco_plaus and eco_plaus != "insufficient_data":
        parts.append(f"Ecological plausibility: {eco_plaus}.")

    parts.append(
        f"[Image: {quality.get('width')}x{quality.get('height')}px, "
        f"quality={quality.get('quality_status')}, blur={quality.get('blur_score')}, "
        f"brightness={quality.get('mean_brightness')}]"
    )
    return " ".join(parts).strip()
