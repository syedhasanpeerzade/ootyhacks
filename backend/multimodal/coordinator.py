"""Master Coordinator synthesizing all 12 specialist reports into one verifiable intelligence report."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from .schemas import AgentReport, MasterCoordinatorReport, UnifiedObservation


def synthesize_master_report(
    observation: UnifiedObservation,
    agent_reports: dict[str, AgentReport],
) -> MasterCoordinatorReport:
    """Distinguish verified facts, AI predictions, and unverified claims into the final dossier."""
    top = observation.species_candidates[0] if observation.species_candidates else None
    fusion = observation.fusion_summary

    sp_rep = agent_reports.get("agent_01_species_id")
    hab_rep = agent_reports.get("agent_02_habitat")
    geo_rep = agent_reports.get("agent_03_geography")
    beh_rep = agent_reports.get("agent_04_behavior")
    clim_rep = agent_reports.get("agent_05_climate")
    cons_rep = agent_reports.get("agent_06_conservation")
    thr_rep = agent_reports.get("agent_07_threats")
    val_rep = agent_reports.get("agent_08_validation")
    res_rep = agent_reports.get("agent_09_research")
    bio_rep = agent_reports.get("agent_10_biodiversity")
    risk_rep = agent_reports.get("agent_11_risk")
    fact_rep = agent_reports.get("agent_12_fact_check")

    inconclusive = bool(
        fact_rep and fact_rep.findings.get("inconclusive_verdict_required")
    ) or (top is None)

    uncertainties: list[str] = []
    limitations: list[str] = []
    references: list[dict[str, Any]] = []
    seen_refs: set[str] = set()

    for rep in agent_reports.values():
        for w in rep.warnings:
            if w not in uncertainties:
                uncertainties.append(w)
        for lim in rep.limitations:
            if lim not in limitations:
                limitations.append(lim)
        for ref in rep.source_references:
            key = str(ref)
            if key not in seen_refs:
                seen_refs.add(key)
                references.append(ref)

    recommended_actions: list[str] = []
    if inconclusive:
        recommended_actions.append("Do NOT record as a confirmed sighting yet; route to human wildlife expert review.")
    if fusion and fusion.agreement_status == "conflicting":
        recommended_actions.append("Collect a corroborating high-resolution photo or bioacoustic recording to resolve modality conflict.")
    if observation.location.latitude is None or observation.location.longitude is None:
        recommended_actions.append("Attach verified GPS coordinates or reserve zone metadata before corridor inclusion.")
    if any(i.quality_flags for i in observation.evidence.images):
        recommended_actions.append("Capture clearer daylight or IR-illuminated frames to resolve image quality flags.")
    if not recommended_actions:
        recommended_actions.append("Archive observation with matched habitat context and monitor for recurring events.")

    # Explicitly separate verified findings, model predictions, and unverified user claims
    verified_facts: list[str] = []
    if observation.evidence.images:
        verified_facts.append(f"{len(observation.evidence.images)} camera/photo asset(s) validated on disk.")
    if observation.evidence.audio:
        verified_facts.append(f"{len(observation.evidence.audio)} audio asset(s) processed with speech vs wildlife separation.")
    if observation.evidence.videos:
        verified_facts.append(f"{len(observation.evidence.videos)} video recording(s) inspected cleanly.")
    if observation.location.matched_habitat:
        verified_facts.append(f"Location matched habitat record '{observation.location.matched_habitat.get('name')}'.")

    ai_predictions: list[str] = [
        f"{c.common_name} ({c.scientific_name or 'unmapped'}): {c.identification_confidence:.0%} via {', '.join(c.supporting_modalities)}"
        for c in observation.species_candidates[:3]
    ]
    user_claims: list[str] = []
    if observation.evidence.text_evidence and observation.evidence.text_evidence.raw_text:
        user_claims.append(f"User text claim (unverified): \"{observation.evidence.text_evidence.raw_text}\"")
    if observation.evidence.text_evidence and observation.evidence.text_evidence.voice_transcript:
        user_claims.append(f"Spoken voice description (unverified): \"{observation.evidence.text_evidence.voice_transcript}\"")

    return MasterCoordinatorReport(
        observation_id=observation.observation_id,
        generated_at=datetime.now(timezone.utc),
        inconclusive=inconclusive,
        final_species_assessment={
            "status": "Inconclusive — Requires Expert Verification" if inconclusive else "Probable Species Match",
            "primary_common_name": top.common_name if top else "Inconclusive",
            "calibrated_confidence": top.identification_confidence if top else 0.0,
            "alternative_candidates": [c.model_dump() for c in observation.species_candidates[1:4]],
            "summary": sp_rep.summary if sp_rep else "No identification summary available.",
        },
        scientific_identification={
            "scientific_name": top.scientific_name if top else None,
            "taxon_group": top.taxon_group if top else "Unknown",
            "similar_species": top.similar_species if top else [],
            "fact_check_status": fact_rep.status if fact_rep else "needs_verification",
        },
        evidence_quality=val_rep.findings if val_rep else {"summary": "Validation unavailable"},
        modality_agreement=fusion.model_dump() if fusion else {"agreement_status": "insufficient"},
        habitat_analysis=hab_rep.findings if hab_rep else {"summary": "Habitat agent failed or skipped"},
        geographical_validation=geo_rep.findings if geo_rep else {"summary": "Geography agent failed or skipped"},
        behavior_analysis=beh_rep.findings if beh_rep else {"summary": "Behavior agent failed or skipped"},
        conservation_status=cons_rep.findings if cons_rep else {"summary": "Conservation agent failed or skipped"},
        threat_assessment=thr_rep.findings if thr_rep else {"summary": "Threat agent failed or skipped"},
        ecological_importance=bio_rep.findings if bio_rep else {"summary": "Biodiversity impact agent failed or skipped"},
        risk_assessment=risk_rep.findings if risk_rep else {"summary": "Risk assessment unavailable"},
        scientific_references=references,
        contradictions=fusion.contradictions if fusion else [],
        uncertainties=uncertainties,
        recommended_actions=recommended_actions,
        evidence_limitations=limitations,
        claim_distinctions={
            "verified_ecological_facts": verified_facts,
            "ai_model_predictions": ai_predictions,
            "unverified_user_claims": user_claims,
        },
    )
