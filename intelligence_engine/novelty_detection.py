"""Generalized multimodal open-set novelty detection.

Uses honest ecological terminology:
  - known_organism
  - unfamiliar_observation (potential biological candidate; requires expert verification)
  - environmental_noise (or unusable non-biological input)
  - ambiguous_observation (insufficient evidence / conflicting cues)

Never labels low-confidence results alone as newly discovered species.
"""

from __future__ import annotations

from typing import Any

DEFAULT_CONFIDENCE_THRESHOLD = 0.60
DEFAULT_DISTANCE_THRESHOLD = 0.45


def classify_open_set_observation(
    *,
    confidence: float | None,
    quality_status: str,
    likely_biological: bool | None,
    embedding_distance: float | None = None,
    confidence_threshold: float = DEFAULT_CONFIDENCE_THRESHOLD,
    distance_threshold: float = DEFAULT_DISTANCE_THRESHOLD,
    model_available: bool = True,
) -> dict[str, Any]:
    """Produce a transparent open-set decision for any modality."""
    reasons: list[str] = []

    if quality_status == "unusable":
        return {
            "category": "environmental_noise",
            "unknown_candidate": False,
            "novelty_score": round(float(embedding_distance), 4) if embedding_distance is not None else None,
            "review_status": "rejected_low_quality",
            "reasons": ["Input quality is unusable for reliable organism recognition."],
        }

    if quality_status == "poor":
        reasons.append("Input quality is poor; interpret predictions cautiously.")

    if not model_available:
        reasons.append("Pretrained recognition model was unavailable for this modality.")
        return {
            "category": "ambiguous_observation",
            "unknown_candidate": False,
            "novelty_score": None,
            "review_status": "needs_review",
            "reasons": reasons,
        }

    novelty = round(float(embedding_distance), 4) if embedding_distance is not None else None
    high_distance = novelty is not None and novelty >= distance_threshold

    if confidence is not None and confidence >= confidence_threshold and not high_distance:
        reasons.append(f"Strong model confidence ({confidence:.2f} >= {confidence_threshold:.2f}).")
        return {
            "category": "known_organism",
            "unknown_candidate": False,
            "novelty_score": novelty,
            "review_status": "auto_accepted" if quality_status == "acceptable" else "needs_review",
            "reasons": reasons,
        }

    if likely_biological is False:
        reasons.append("Evidence indicates non-biological / environmental background input.")
        return {
            "category": "environmental_noise",
            "unknown_candidate": False,
            "novelty_score": novelty,
            "review_status": "rejected_noise",
            "reasons": reasons,
        }

    if likely_biological is True and (
        confidence is None or confidence < confidence_threshold or high_distance
    ):
        reasons.append(
            "Potential biological observation did not confidently match known reference classes."
        )
        if high_distance:
            reasons.append(
                f"Embedding distance ({novelty:.2f}) exceeds rejection threshold ({distance_threshold:.2f})."
            )
        reasons.append("Flagged as unfamiliar observation requiring expert verification.")
        return {
            "category": "unfamiliar_observation",
            "unknown_candidate": True,
            "novelty_score": novelty,
            "review_status": "needs_review",
            "reasons": reasons,
        }

    reasons.append("Insufficient evidence to distinguish a known organism from an unfamiliar call/image.")
    return {
        "category": "ambiguous_observation",
        "unknown_candidate": False,
        "novelty_score": novelty,
        "review_status": "needs_review",
        "reasons": reasons,
    }
