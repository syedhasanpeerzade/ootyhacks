"""Evidence-based explanation builder matching the Beyond the Canopy JSON contract.

Stage 5 module: converts pipeline outputs into concise, human-readable explanations
without fabricating scores or making unsupported species-discovery claims.
"""

from __future__ import annotations

from typing import Any

from audio_engine.novelty_detection import NoveltyDecision
from audio_engine.signal_analysis import SignalAssessment


def build_explanation(
    decision: NoveltyDecision,
    signal: SignalAssessment,
    top_detection: dict[str, Any] | None = None,
) -> str:
    """Create a concise explanation summarizing why an observation received its status."""
    parts: list[str] = []

    if decision.category == "known_species" and top_detection is not None:
        species = top_detection.get("common_name") or top_detection.get("species") or "unknown"
        conf = top_detection.get("confidence")
        conf_str = f"{float(conf):.2f}" if conf is not None else "n/a"
        parts.append(f"Matched known species '{species}' (confidence {conf_str}).")
    elif decision.category == "unknown_candidate":
        parts.append("Flagged as potential unfamiliar biological observation.")
    elif decision.category == "environmental_noise":
        noise_label = decision.noise_type or "background interference"
        parts.append(f"Likely environmental noise / non-target audio ({noise_label}).")
    else:
        parts.append("Ambiguous observation requiring human review.")

    # Append unique supporting reasons (already grounded in measurements).
    for reason in decision.reasons:
        cleaned = reason.strip()
        if cleaned and cleaned not in parts:
            parts.append(cleaned)

    # Always note when embedding novelty was not available.
    if decision.novelty_score is None and decision.category in {"unknown_candidate", "ambiguous"}:
        parts.append("Embedding-based novelty score unavailable (null).")

    # Include compact signal summary for transparency.
    if signal.duration_seconds > 0:
        parts.append(
            f"[Signal: {signal.duration_seconds:.1f}s, quality={signal.quality_status}, "
            f"bio-band={signal.bio_band_energy_ratio * 100:.0f}%, "
            f"flatness={signal.spectral_flatness_mean:.2f}]"
        )

    return " ".join(parts)


def assemble_observation_json(
    observation_id: str,
    decision: NoveltyDecision,
    signal: SignalAssessment,
    top_detection: dict[str, Any] | None,
    detections: list[dict[str, Any]],
    spectrogram_path: str | None,
) -> dict[str, Any]:
    """Build the exact JSON contract requested for Beyond the Canopy integration."""
    predicted_species: str | None = None
    scientific_name: str | None = None
    confidence: float | None = None

    # Only populate top-level species fields when the model actually produced a detection.
    # For rejected environmental noise with weak stray hits, keep top-level species null
    # while preserving raw model outputs inside `detections` for transparency.
    if top_detection is not None and decision.category != "environmental_noise":
        predicted_species = top_detection.get("common_name") or top_detection.get("species")
        scientific_name = top_detection.get("scientific_name")
        raw_conf = top_detection.get("confidence")
        confidence = round(float(raw_conf), 4) if raw_conf is not None else None

    return {
        "observation_id": observation_id,
        "modality": "audio",
        "predicted_species": predicted_species,
        "scientific_name": scientific_name,
        "confidence": confidence,
        "biological_signal": decision.biological_signal,
        "unknown_candidate": decision.unknown_candidate,
        "novelty_score": decision.novelty_score,
        "noise_type": decision.noise_type,
        "review_status": decision.review_status,
        "explanation": build_explanation(decision, signal, top_detection),
        "audio_duration": round(float(signal.duration_seconds), 4)
        if signal.duration_seconds > 0
        else None,
        "spectrogram_path": spectrogram_path,
        "detections": detections,
    }
