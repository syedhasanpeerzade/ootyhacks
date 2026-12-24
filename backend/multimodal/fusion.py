"""Calibrated multimodal species evidence fusion preserving cross-modal disagreements."""

from __future__ import annotations

import math
from collections import defaultdict
from typing import Any

from .providers import lookup_catalog_species
from .schemas import (
    EvidenceBundle,
    LocationContext,
    ModalityFusionSummary,
    SpeciesCandidate,
)

# Modality reliability multipliers prevent weak/unverified sources (text/noisy audio) from inflating score
MODALITY_WEIGHTS: dict[str, float] = {
    "camera": 1.00,
    "image": 1.00,
    "video": 0.90,
    "animal_audio": 0.85,
    "voice_transcript": 0.45,
    "text": 0.40,
}


def fuse_multimodal_species_evidence(
    evidence: EvidenceBundle,
    location: LocationContext,
) -> tuple[list[SpeciesCandidate], ModalityFusionSummary]:
    """Combine multimodal species predictions without blindly averaging conflicting signals."""
    per_mod_top: dict[str, dict[str, Any]] = {}
    evidence_by_species: dict[str, list[dict[str, Any]]] = defaultdict(list)

    def _add_vote(label: str | None, modality: str, eid: str, conf: float, sci: str | None = None, sim: bool = True, note: str = "") -> None:
        if not label:
            return
        low = label.strip().lower()
        if low in {"no detection", "environmental noise", "unknown", ""}:
            return
        cat = lookup_catalog_species(label) or lookup_catalog_species(sci)
        canon_name = cat["common_name"] if cat else label.strip()
        canon_sci = cat["scientific_name"] if cat else sci

        evidence_by_species[canon_name].append({
            "evidence_id": eid,
            "modality": modality,
            "confidence": round(float(conf), 4),
            "scientific_name": canon_sci,
            "taxon_group": cat["taxon_group"] if cat else "Unknown",
            "is_simulated": sim,
            "note": note,
        })

        prev = per_mod_top.get(modality)
        if prev is None or conf > prev["confidence"]:
            per_mod_top[modality] = {
                "label": canon_name,
                "scientific_name": canon_sci,
                "confidence": round(float(conf), 4),
                "evidence_id": eid,
                "is_simulated": sim,
            }

    # 1. Gather predictions from images / live camera / sampled video frames
    for img in evidence.images:
        mod = "camera" if img.source_channel == "camera" else ("video" if img.source_channel == "video_frame" else "image")
        for det in img.detections:
            _add_vote(
                det.get("predicted_label"),
                mod,
                img.evidence_id,
                float(det.get("confidence", 0.0)),
                det.get("scientific_name"),
                bool(det.get("is_simulated", True)),
                note=f"quality_score={img.quality_score}",
            )

    # 2. Gather wildlife audio / voice transcript clues
    for aud in evidence.audio:
        if aud.classified_as == "environmental_noise":
            continue
        mod = "voice_transcript" if aud.classified_as == "human_speech" else (
            "video" if aud.source_channel == "video_audio" else "animal_audio"
        )
        for clue in aud.species_clues:
            if clue.get("signal_class") == "environmental_noise":
                continue
            _add_vote(
                clue.get("predicted_label"),
                mod,
                aud.evidence_id,
                float(clue.get("confidence", 0.0)),
                clue.get("scientific_name"),
                bool(clue.get("is_simulated", True)),
                note=f"audio_class={aud.classified_as}",
            )

    # 3. Video container predictions
    for vid in evidence.videos:
        for vp in vid.frame_species_predictions:
            _add_vote(
                vp.get("label"),
                "video",
                vid.evidence_id,
                float(vp.get("confidence", 0.0)),
                vp.get("scientific_name"),
                bool(vp.get("is_simulated", True)),
            )

    # 4. Unverified text observations (kept capped so claims cannot fabricate certainty)
    if evidence.text_evidence:
        for clue in evidence.text_evidence.extracted_clues.get("candidate_clues", []):
            _add_vote(
                clue.get("common_name"),
                "text",
                evidence.text_evidence.evidence_id,
                min(0.60, float(clue.get("clue_score", 0.35))),
                clue.get("scientific_name"),
                sim=False,
                note="unverified_user_claim",
            )

    if not evidence_by_species:
        return [], ModalityFusionSummary(
            agreement_status="insufficient",
            agreement_score=0.0,
            contradictions=[],
            per_modality_top_predictions=per_mod_top,
            fusion_notes=["No wildlife biological species predictions were extracted from the submitted evidence."],
        )

    # Detect cross-modality disagreements explicitly (exclude secondary modalities tied to the exact same label)
    distinct_top_labels = {v["label"] for v in per_mod_top.values() if "unidentified" not in v["label"].lower()}
    contradictions: list[dict[str, Any]] = []
    if len(distinct_top_labels) > 1:
        mod_pairs = [(m, v["label"], v["confidence"], v["evidence_id"]) for m, v in per_mod_top.items()]
        contradictions.append({
            "type": "cross_modality_species_disagreement",
            "severity": "high",
            "modalities": {m: {"label": lbl, "confidence": c, "evidence_id": eid} for m, lbl, c, eid in mod_pairs},
            "description": (
                "Modalities predict different species: "
                + "; ".join(f"{m} predicts {lbl} ({c:.0%})" for m, lbl, c, _ in mod_pairs)
                + ". Conflict preserved rather than blindly averaged."
            ),
        })

    # Calibrate candidate confidences using noisy-OR / reliability log-odds weighted fusion + disagreement penalty
    has_conflict = len(contradictions) > 0
    habitat_cat = (location.matched_habitat or {}).get("category")

    candidates: list[SpeciesCandidate] = []
    for sp_name, votes in evidence_by_species.items():
        cat = lookup_catalog_species(sp_name)
        supp_mods = sorted({v["modality"] for v in votes})

        # Reliability-weighted log-odds aggregation clipped strictly below spurious certainty
        total_w = 0.0
        weighted_conf = 0.0
        for v in votes:
            w = MODALITY_WEIGHTS.get(v["modality"], 0.5)
            total_w += w
            weighted_conf += w * float(v["confidence"])

        base_conf = weighted_conf / max(total_w, 1e-6)
        # Small corroboration boost only when 2+ INDEPENDENT non-text biological modalities agree
        sensor_mods = [m for m in supp_mods if m not in {"text", "voice_transcript"}]
        if len(sensor_mods) >= 2 and not has_conflict:
            base_conf = min(0.95, base_conf + 0.06 * (len(sensor_mods) - 1))

        # Apply explicit disagreement penalty if another modality points to a different identified species
        contrad_list: list[dict[str, Any]] = []
        if has_conflict and "unidentified" not in sp_name.lower():
            other_mods = [
                {"modality": m, "label": info["label"], "confidence": info["confidence"], "evidence_id": info["evidence_id"]}
                for m, info in per_mod_top.items()
                if info["label"] != sp_name
            ]
            if other_mods:
                contrad_list = other_mods
                base_conf *= 0.72  # Explicit uncertainty downgrade when conflicting evidence exists

        # Geography / habitat alignment check
        limits: list[str] = []
        if all(v.get("is_simulated") for v in votes):
            limits.append("Derived from local demo fallback adapter rather than live field neural weights.")
        if all(m in {"text", "voice_transcript"} for m in supp_mods):
            base_conf = min(base_conf, 0.55)
            limits.append("Supported only by unverified user description/speech; requires sensor corroboration.")
        if habitat_cat and cat and habitat_cat not in cat["habitats"]:
            limits.append(f"Matched habitat '{habitat_cat}' differs from typical {sp_name} habitats ({', '.join(cat['habitats'])}).")
            base_conf *= 0.85
        if location.latitude is None or location.longitude is None:
            limits.append("No GPS coordinates provided; geographical range plausibility unverified.")

        candidates.append(
            SpeciesCandidate(
                common_name=sp_name,
                scientific_name=cat["scientific_name"] if cat else votes[0].get("scientific_name"),
                taxon_group=cat["taxon_group"] if cat else votes[0].get("taxon_group", "Unknown"),
                identification_confidence=round(min(0.98, max(0.05, base_conf)), 4),
                supporting_modalities=supp_mods,
                supporting_evidence=votes,
                contradictory_evidence=contrad_list,
                similar_species=cat["similar_species"] if cat else [],
                limitations=limits,
            )
        )

    candidates.sort(key=lambda c: c.identification_confidence, reverse=True)

    # Determine overall Modality Agreement status
    if len(per_mod_top) <= 1:
        agreement_status = "single_modality"
        agreement_score = candidates[0].identification_confidence if candidates else 0.0
        notes = [f"Single source ({next(iter(per_mod_top.keys()), 'none')}) contributed candidate identification."]
    elif not contradictions:
        agreement_status = "unanimous"
        agreement_score = round(min(0.96, sum(v["confidence"] for v in per_mod_top.values()) / len(per_mod_top)), 4)
        notes = [f"Independent modalities ({', '.join(sorted(per_mod_top.keys()))}) agree on '{candidates[0].common_name}'."]
    elif len(distinct_top_labels) == 2 and any("text" in m or "voice" in m for m in per_mod_top):
        agreement_status = "partial_agreement"
        agreement_score = 0.50
        notes = [contradictions[0]["description"]]
    else:
        agreement_status = "conflicting"
        agreement_score = round(max(0.15, candidates[0].identification_confidence * 0.65), 4)
        notes = [contradictions[0]["description"]]

    return candidates, ModalityFusionSummary(
        agreement_status=agreement_status,  # type: ignore[arg-type]
        agreement_score=agreement_score,
        contradictions=contradictions,
        per_modality_top_predictions=per_mod_top,
        fusion_notes=notes,
    )
