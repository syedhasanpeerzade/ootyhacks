"""Uncertainty-aware unknown candidate detection.

Stage 5 module for Beyond the Canopy.

Core scientific guardrail:
- A low-confidence model score alone is NOT evidence of a new species!
- We separate four explicit outcomes:
  1. known_species          -> Strong pretrained model confidence.
  2. unknown_candidate      -> Clear/likely biological acoustic structure that does
                               NOT confidently match known classes (and/or shows
                               high embedding novelty when embeddings are available).
                               Still requires expert verification.
  3. environmental_noise    -> Silent, heavily clipped, or broadband/low-frequency
                               interference with no strong species match.
  4. ambiguous              -> Weak/mixed evidence or insufficient recording quality.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from audio_engine.signal_analysis import SignalAssessment


# Conservative initial thresholds for the hackathon prototype.
# Tune these on real Western Ghats validation recordings once collected.
KNOWN_CONFIDENCE_THRESHOLD = 0.60
MODERATE_CONFIDENCE_THRESHOLD = 0.30
HIGH_NOVELTY_DISTANCE_THRESHOLD = 0.45  # cosine distance (only used when embeddings exist)


@dataclass
class NoveltyDecision:
    """Routing decision produced from model confidence, signal quality, and novelty."""

    category: str                  # "known_species" | "unknown_candidate" | "environmental_noise" | "ambiguous"
    biological_signal: bool | None
    unknown_candidate: bool
    novelty_score: float | None    # ONLY populated when computed from real embeddings
    noise_type: str | None
    review_status: str             # "auto_accepted" | "needs_review" | "rejected_noise" | "pending"
    reasons: list[str]

    def to_dict(self) -> dict[str, Any]:
        return {
            "category": self.category,
            "biological_signal": self.biological_signal,
            "unknown_candidate": self.unknown_candidate,
            "novelty_score": self.novelty_score,
            "noise_type": self.noise_type,
            "review_status": self.review_status,
            "reasons": self.reasons,
        }


def evaluate_observation(
    signal: SignalAssessment,
    top_detection: dict[str, Any] | None,
    embedding_novelty_score: float | None = None,
    model_available: bool = True,
) -> NoveltyDecision:
    """Classify an observation without forcing unfamiliar audio into known classes.

    Args:
        signal: Output of assess_signal().
        top_detection: Highest-confidence real BirdNET detection dict (or None).
        embedding_novelty_score: Real nearest-neighbor cosine distance in [0, 1]
            from learned audio embeddings, or None if embeddings are unavailable.
        model_available: False if the species model failed or was not run.
    """
    reasons: list[str] = []
    conf: float | None = None
    if top_detection is not None and top_detection.get("confidence") is not None:
        conf = float(top_detection["confidence"])

    novelty_val = (
        round(float(embedding_novelty_score), 4)
        if embedding_novelty_score is not None
        else None
    )

    if signal.issues:
        reasons.extend(signal.issues)

    # Case 1: Completely unusable/silent audio.
    if signal.activity_hint == "silent" or signal.quality_status == "unusable":
        reasons.append("Recording quality is insufficient for species identification.")
        return NoveltyDecision(
            category="environmental_noise",
            biological_signal=False,
            unknown_candidate=False,
            novelty_score=novelty_val,
            noise_type=signal.suspected_noise_type or "silence",
            review_status="rejected_noise",
            reasons=reasons,
        )

    # Case 2: Strong pretrained model confidence -> known species.
    if conf is not None and conf >= KNOWN_CONFIDENCE_THRESHOLD:
        reasons.append(
            f"Known species prediction with strong model confidence ({conf:.2f} >= {KNOWN_CONFIDENCE_THRESHOLD:.2f})."
        )
        if novelty_val is not None and novelty_val >= HIGH_NOVELTY_DISTANCE_THRESHOLD:
            reasons.append(
                f"However, embedding distance ({novelty_val:.2f}) is elevated; recommend quick check."
            )
            return NoveltyDecision(
                category="known_species",
                biological_signal=True,
                unknown_candidate=False,
                novelty_score=novelty_val,
                noise_type=None,
                review_status="needs_review",
                reasons=reasons,
            )
        return NoveltyDecision(
            category="known_species",
            biological_signal=True,
            unknown_candidate=False,
            novelty_score=novelty_val,
            noise_type=None,
            review_status="auto_accepted",
            reasons=reasons,
        )

    # Case 3: No strong species match + acoustic evidence looks like noise.
    if signal.activity_hint == "likely_noise":
        reasons.append(
            f"Potential environmental interference ({signal.suspected_noise_type or 'ambient noise'}) "
            "and no strong known-species match."
        )
        return NoveltyDecision(
            category="environmental_noise",
            biological_signal=False,
            unknown_candidate=False,
            novelty_score=novelty_val,
            noise_type=signal.suspected_noise_type,
            review_status="rejected_noise",
            reasons=reasons,
        )

    # Case 4: Model unavailable -> stay honest & ambiguous (do not guess).
    if not model_available:
        reasons.append("Species recognition model was unavailable for this run.")
        bio = True if signal.activity_hint == "likely_biological" else None
        return NoveltyDecision(
            category="ambiguous",
            biological_signal=bio,
            unknown_candidate=False,
            novelty_score=novelty_val,
            noise_type=None,
            review_status="needs_review",
            reasons=reasons,
        )

    # Case 5: Likely biological signal, yet low/no known-species confidence -> unknown candidate.
    # Notice: we DO NOT trigger unknown_candidate solely from low confidence; we require
    # supporting biological signal evidence (and/or high real embedding novelty).
    high_embedding_novelty = (
        novelty_val is not None and novelty_val >= HIGH_NOVELTY_DISTANCE_THRESHOLD
    )
    low_or_no_match = conf is None or conf < KNOWN_CONFIDENCE_THRESHOLD

    if signal.activity_hint == "likely_biological" and low_or_no_match:
        if conf is None:
            reasons.append(
                "Likely biological signal detected in 0.5–10 kHz band, but no known species matched above threshold."
            )
        else:
            reasons.append(
                f"Likely biological signal with low confidence across known classes (top confidence {conf:.2f})."
            )
        if high_embedding_novelty:
            reasons.append(
                f"Similarity to existing reference embeddings is low (novelty distance {novelty_val:.2f})."
            )
        reasons.append(
            "Flagged as unfamiliar biological candidate for expert verification (not confirmed as a new species)."
        )
        return NoveltyDecision(
            category="unknown_candidate",
            biological_signal=True,
            unknown_candidate=True,
            novelty_score=novelty_val,
            noise_type=None,
            review_status="needs_review",
            reasons=reasons,
        )

    # Case 6: Moderate confidence or uncertain acoustic cues -> keep ambiguous.
    if conf is not None and conf >= MODERATE_CONFIDENCE_THRESHOLD:
        reasons.append(
            f"Moderate model confidence ({conf:.2f}) below auto-accept threshold ({KNOWN_CONFIDENCE_THRESHOLD:.2f}); keeping for review."
        )
    elif conf is not None:
        reasons.append(
            f"Low model confidence ({conf:.2f}) without clear biological signal evidence; cannot treat as unknown species."
        )
    else:
        reasons.append(
            "Insufficient evidence to confirm either a known species or an unfamiliar biological call."
        )

    if high_embedding_novelty:
        reasons.append(
            f"Embedding distance ({novelty_val:.2f}) is elevated compared to reference observations."
        )

    return NoveltyDecision(
        category="ambiguous",
        biological_signal=None,
        unknown_candidate=False,
        novelty_score=novelty_val,
        noise_type=None,
        review_status="needs_review",
        reasons=reasons,
    )
