"""Transparent late-fusion module combining audio, image, and ecological evidence.

Design principles:
  - Keeps each modality's individual prediction intact inside `evidence`.
  - Works gracefully when only ONE modality (audio OR image) is supplied.
  - Explicitly detects cross-modal taxonomic agreements AND disagreements.
  - NEVER claims two separate inputs (e.g., an audio clip and a photo) represent
    the same individual animal without sufficient spatiotemporal verification.
"""

from __future__ import annotations

from typing import Any


def fuse_modalities(
    *,
    observation_id: str,
    audio_result: dict[str, Any] | None = None,
    image_result: dict[str, Any] | None = None,
    ecological_context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Combine available audio, image, and ecological outputs using transparent late fusion."""
    evidence: list[dict[str, Any]] = []
    notes: list[str] = []
    modalities_used: list[str] = []

    if audio_result is not None:
        modalities_used.append("audio")
        evidence.append(
            {
                "modality": "audio",
                "predicted_species": audio_result.get("predicted_species"),
                "scientific_name": audio_result.get("scientific_name"),
                "confidence": audio_result.get("confidence"),
                "unknown_candidate": audio_result.get("unknown_candidate", False),
                "review_status": audio_result.get("review_status"),
            }
        )

    if image_result is not None:
        modalities_used.append("image")
        evidence.append(
            {
                "modality": "image",
                "organism_group": image_result.get("organism_group"),
                "predicted_species": image_result.get("predicted_species"),
                "scientific_name": image_result.get("scientific_name"),
                "confidence": image_result.get("confidence"),
                "unknown_candidate": image_result.get("unknown_candidate", False),
                "quality_status": image_result.get("quality_status"),
                "review_status": image_result.get("review_status"),
            }
        )

    eco = ecological_context or {}
    if eco:
        evidence.append(
            {
                "modality": "ecology",
                "ecological_plausibility": eco.get("ecological_plausibility"),
                "within_western_ghats_bbox": eco.get("within_western_ghats_bbox"),
                "gbif_india_occurrence_count": eco.get("gbif_india_occurrence_count"),
            }
        )

    # Determine modality label.
    if len(modalities_used) == 2:
        modality_label = "multimodal"
    elif len(modalities_used) == 1:
        modality_label = modalities_used[0]
    else:
        modality_label = "none"

    a_sci = (audio_result or {}).get("scientific_name")
    i_sci = (image_result or {}).get("scientific_name")
    a_sp = (audio_result or {}).get("predicted_species")
    i_sp = (image_result or {}).get("predicted_species")
    a_conf = (audio_result or {}).get("confidence")
    i_conf = (image_result or {}).get("confidence")

    predicted_species: str | None = None
    scientific_name: str | None = None
    confidence: float | None = None
    organism_group: str | None = (image_result or {}).get("organism_group") or eco.get("organism_group")
    agreement_status = "single_modality"

    # Cross-modal comparison when both species names exist.
    if a_sp and i_sp:
        same_sci = bool(a_sci and i_sci and a_sci.strip().lower() == i_sci.strip().lower())
        same_common = a_sp.strip().lower() == i_sp.strip().lower()
        if same_sci or same_common:
            agreement_status = "agreement"
            predicted_species = a_sp
            scientific_name = a_sci or i_sci
            valid_confs = [c for c in (a_conf, i_conf) if c is not None]
            confidence = round(float(sum(valid_confs) / len(valid_confs)), 4) if valid_confs else None
            notes.append(
                "Audio and image predictions agree taxonomically. "
                "Note: agreement does not prove both recordings captured the same individual."
            )
        else:
            agreement_status = "conflict"
            notes.append(
                f"Cross-modal disagreement: audio suggests '{a_sp}' while image suggests '{i_sp}'. "
                "Keeping observation for expert review instead of forcing a single species."
            )
    elif a_sp:
        predicted_species = a_sp
        scientific_name = a_sci
        confidence = a_conf
        organism_group = organism_group or "animal"
        notes.append("Species candidate comes from audio modality only.")
    elif i_sp:
        predicted_species = i_sp
        scientific_name = i_sci
        confidence = i_conf
        notes.append("Species candidate comes from image modality only.")
    else:
        notes.append("No species-level prediction available from provided modalities.")

    # Aggregate uncertainty & unknown candidate flag conservatively.
    unknown_candidate = bool(
        (audio_result or {}).get("unknown_candidate", False)
        or (image_result or {}).get("unknown_candidate", False)
    )
    novelty_candidates = [
        v
        for v in (
            (audio_result or {}).get("novelty_score"),
            (image_result or {}).get("novelty_score"),
        )
        if v is not None
    ]
    novelty_score = round(float(max(novelty_candidates)), 4) if novelty_candidates else None

    eco_plaus = eco.get("ecological_plausibility")
    if eco_plaus == "unusual_for_region":
        notes.append("Ecological context flags potential range conflict; expert review prioritized.")

    if agreement_status == "conflict" or unknown_candidate or eco_plaus == "unusual_for_region":
        review_status = "needs_review"
    elif predicted_species and confidence is not None and confidence >= 0.60:
        review_status = "auto_accepted"
    elif not modalities_used:
        review_status = "pending"
    else:
        review_status = "needs_review"

    # Quality summary (worst available).
    qualities = [
        q
        for q in (
            (image_result or {}).get("quality_status"),
            "poor" if (audio_result or {}).get("review_status") == "rejected_noise" else None,
        )
        if q is not None
    ]
    quality_status = "unusable" if "unusable" in qualities else ("poor" if "poor" in qualities else "acceptable")

    return {
        "observation_id": observation_id,
        "modality": modality_label,
        "organism_group": organism_group,
        "predicted_species": predicted_species,
        "scientific_name": scientific_name,
        "confidence": confidence,
        "unknown_candidate": unknown_candidate,
        "novelty_score": novelty_score,
        "quality_status": quality_status,
        "ecological_context": eco,
        "evidence": evidence,
        "explanation": " ".join(notes).strip(),
        "review_status": review_status,
        "agreement_status": agreement_status,
        "audio_details": audio_result,
        "image_details": image_result,
    }
