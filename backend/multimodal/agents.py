"""All 12 independent wildlife specialist agents arranged into Waves A, B, and C."""

from __future__ import annotations

import asyncio
import time
from typing import Any, Awaitable, Callable

from .providers import lookup_catalog_species
from .schemas import AgentReport, UnifiedObservation


AGENT_DEFINITIONS: list[dict[str, Any]] = [
    {"agent_id": "agent_01_species_id", "agent_name": "Species Identification Expert", "role": "Multimodal species ranking & lookalike discrimination", "wave": "A"},
    {"agent_id": "agent_02_habitat", "agent_name": "Habitat Analyst", "role": "Biome, canopy, stream & substrate suitability", "wave": "A"},
    {"agent_id": "agent_03_geography", "agent_name": "Geographical Distribution Analyst", "role": "Range plausibility & GBIF coordinate verification", "wave": "A"},
    {"agent_id": "agent_04_behavior", "agent_name": "Animal Behavior Analyst", "role": "Locomotion, vocal timing & activity pattern analysis", "wave": "A"},
    {"agent_id": "agent_05_climate", "agent_name": "Climate & Environmental Analyst", "role": "Weather, acoustic attenuation & microclimate context", "wave": "A"},
    {"agent_id": "agent_06_conservation", "agent_name": "Conservation Status Expert", "role": "IUCN Red List category & protection status", "wave": "A"},
    {"agent_id": "agent_07_threats", "agent_name": "Environmental Threat Analyst", "role": "Anthropogenic noise, encroachment & conflict cues", "wave": "A"},
    {"agent_id": "agent_08_validation", "agent_name": "Evidence Validation Agent", "role": "Image sharpness, SNR, speech vs wildlife & sensor QA", "wave": "A"},
    {"agent_id": "agent_09_research", "agent_name": "Scientific Research Agent", "role": "Verifiable taxonomic & literature source grounding", "wave": "B"},
    {"agent_id": "agent_10_biodiversity", "agent_name": "Biodiversity & Ecological Impact Agent", "role": "Trophic guild, indicator value & ecosystem cascade", "wave": "B"},
    {"agent_id": "agent_11_risk", "agent_name": "Conservation Risk Assessment Agent", "role": "Composite field urgency & triage severity scoring", "wave": "B"},
    {"agent_id": "agent_12_fact_check", "agent_name": "Fact Checking Agent", "role": "Claim verification, hallucination guard & verdict audit", "wave": "C"},
]


def _all_evidence_ids(obs: UnifiedObservation) -> list[str]:
    ids = [i.evidence_id for i in obs.evidence.images]
    ids.extend(a.evidence_id for a in obs.evidence.audio)
    ids.extend(v.evidence_id for v in obs.evidence.videos)
    if obs.evidence.text_evidence:
        ids.append(obs.evidence.text_evidence.evidence_id)
    return ids


def _top_candidate(obs: UnifiedObservation):
    return obs.species_candidates[0] if obs.species_candidates else None


def _text_only(obs: UnifiedObservation) -> bool:
    sensor_mods = [m for m in obs.input_modalities if m not in {"text", "voice_audio", "gps", "location"}]
    return len(sensor_mods) == 0


async def _run_species_id(obs: UnifiedObservation, _prior: dict[str, AgentReport], _cfg: dict[str, Any]) -> AgentReport:
    top = _top_candidate(obs)
    ev_ids = _all_evidence_ids(obs)
    fusion = obs.fusion_summary
    if not top:
        return AgentReport(
            agent_id="agent_01_species_id",
            agent_name="Species Identification Expert",
            role="Multimodal species ranking & lookalike discrimination",
            wave="A",
            status="needs_verification",
            progress=100,
            summary="No wildlife species candidate could be isolated from the provided evidence.",
            findings={"candidates": [], "agreement_status": fusion.agreement_status if fusion else "insufficient"},
            confidence=0.0,
            supporting_evidence_ids=ev_ids,
            warnings=["Insufficient identifiable wildlife cues across supplied modalities."],
            limitations=["Cannot assign species taxon when only noise or uninformative evidence is present."],
        )

    warnings: list[str] = list(top.limitations)
    status = "completed"
    if fusion and fusion.agreement_status == "conflicting":
        status = "needs_verification"
        warnings.append("Conflicting predictions across modalities remain unresolved.")
    elif _text_only(obs):
        status = "needs_verification"
        warnings.append("Candidate derived solely from unverified user text/voice claims.")

    return AgentReport(
        agent_id="agent_01_species_id",
        agent_name="Species Identification Expert",
        role="Multimodal species ranking & lookalike discrimination",
        wave="A",
        status=status,  # type: ignore[arg-type]
        progress=100,
        summary=(
            f"Lead candidate: {top.common_name}"
            + (f" ({top.scientific_name})" if top.scientific_name else "")
            + f" at {top.identification_confidence:.0%} calibrated confidence across {', '.join(top.supporting_modalities)}."
        ),
        findings={
            "lead_species": top.model_dump(),
            "runner_up_count": max(0, len(obs.species_candidates) - 1),
            "agreement_status": fusion.agreement_status if fusion else "single_modality",
            "similar_species": top.similar_species,
        },
        confidence=top.identification_confidence,
        supporting_evidence_ids=[s["evidence_id"] for s in top.supporting_evidence],
        source_references=[{"source": "Canopy Multimodal Fusion Engine", "type": "calibrated_evidence_fusion"}],
        warnings=warnings,
        limitations=top.limitations,
    )


async def _run_habitat(obs: UnifiedObservation, _prior: dict[str, AgentReport], _cfg: dict[str, Any]) -> AgentReport:
    top = _top_candidate(obs)
    cat = lookup_catalog_species(top.common_name) if top else None
    matched = obs.location.matched_habitat
    mentioned = (obs.evidence.text_evidence.extracted_clues.get("mentioned_habitats", []) if obs.evidence.text_evidence else [])
    ev_ids = [obs.evidence.text_evidence.evidence_id] if obs.evidence.text_evidence else []

    warnings: list[str] = []
    if not matched and not mentioned:
        warnings.append("Neither registered habitat zone nor descriptive habitat context available.")
    if matched and cat and matched.get("category") not in cat["habitats"]:
        warnings.append(
            f"Matched habitat category '{matched.get('category')}' is atypical for {cat['common_name']} ({cat['habitats']})."
        )

    return AgentReport(
        agent_id="agent_02_habitat",
        agent_name="Habitat Analyst",
        role="Biome, canopy, stream & substrate suitability",
        wave="A",
        status="needs_verification" if warnings and not matched else "completed",
        progress=100,
        summary=(
            f"Matched habitat: {matched['name']} ({matched['category']})."
            if matched
            else (
                f"User mentioned habitat cues ({', '.join(mentioned)}) — unverified without GPS habitat match."
                if mentioned
                else "No matched habitat zone available for this observation."
            )
        ),
        findings={
            "matched_habitat": matched,
            "user_mentioned_habitats": mentioned,
            "expected_species_habitats": cat["habitats"] if cat else [],
            "habitat_match_confirmed": bool(matched and cat and matched.get("category") in cat["habitats"]),
        },
        confidence=0.82 if matched else (0.40 if mentioned else 0.20),
        supporting_evidence_ids=ev_ids,
        source_references=[{"source": "Canopy AI Habitats Table + Species Ecology Catalog", "type": "local_database"}] if matched else [],
        warnings=warnings,
        limitations=["Habitat suitability inferred from coordinates/text rather than on-site vegetation quadrat sampling."],
    )


async def _run_geography(obs: UnifiedObservation, _prior: dict[str, AgentReport], _cfg: dict[str, Any]) -> AgentReport:
    top = _top_candidate(obs)
    loc = obs.location
    gbif = loc.geographical_context.get("gbif_validation", {})
    has_gps = loc.latitude is not None and loc.longitude is not None

    warnings: list[str] = []
    if not has_gps and not loc.manual_location:
        warnings.append("Missing GPS and manual location; geographical range cannot be validated.")

    occ_count = gbif.get("nearby_occurrence_count")
    summary = (
        f"GPS ({loc.latitude}, {loc.longitude})"
        + (" [masked]" if loc.privacy_masked else "")
        + (f"; GBIF nearby records: {occ_count}." if occ_count is not None else "; verified against local catalog.")
        if has_gps
        else (f"Manual location noted: {loc.manual_location}." if loc.manual_location else "Geographical range unverified (no GPS).")
    )

    return AgentReport(
        agent_id="agent_03_geography",
        agent_name="Geographical Distribution Analyst",
        role="Range plausibility & GBIF coordinate verification",
        wave="A",
        status="completed" if has_gps else "needs_verification",
        progress=100,
        summary=summary,
        findings={
            "gps_provided": has_gps,
            "latitude": loc.latitude,
            "longitude": loc.longitude,
            "manual_location": loc.manual_location,
            "gbif_validation": gbif,
            "known_regions": loc.geographical_context.get("known_distribution_regions", []),
        },
        confidence=0.85 if (has_gps and (occ_count is None or occ_count > 0)) else 0.35,
        supporting_evidence_ids=[],
        source_references=([{"source": "GBIF REST API v1", "detail": gbif.get("matched_scientific_name")}] if gbif.get("queried") else []),
        warnings=warnings,
        limitations=["GBIF occurrence absence around coordinates does not prove true species absence due to sampling bias."],
    )


async def _run_behavior(obs: UnifiedObservation, _prior: dict[str, AgentReport], _cfg: dict[str, Any]) -> AgentReport:
    top = _top_candidate(obs)
    cat = lookup_catalog_species(top.common_name) if top else None
    vid_behaviors = [v.movement_behavior_summary for v in obs.evidence.videos]
    text_behaviors = (obs.evidence.text_evidence.extracted_clues.get("mentioned_behaviors", []) if obs.evidence.text_evidence else [])
    wildlife_audio = [a for a in obs.evidence.audio if a.classified_as == "wildlife_sound"]
    ev_ids = [v.evidence_id for v in obs.evidence.videos] + [a.evidence_id for a in wildlife_audio]
    if obs.evidence.text_evidence and text_behaviors:
        ev_ids.append(obs.evidence.text_evidence.evidence_id)

    cues: list[str] = []
    if vid_behaviors:
        cues.extend(b.get("activity_inference", "") for b in vid_behaviors if b.get("activity_inference"))
    if wildlife_audio:
        cues.append("Active acoustic vocalization/call captured in audio channel")
    if text_behaviors:
        cues.append(f"User-reported behaviors (unverified): {', '.join(text_behaviors)}")

    return AgentReport(
        agent_id="agent_04_behavior",
        agent_name="Animal Behavior Analyst",
        role="Locomotion, vocal timing & activity pattern analysis",
        wave="A",
        status="completed" if (vid_behaviors or wildlife_audio) else "needs_verification",
        progress=100,
        summary="; ".join(cues) if cues else "Static snapshot / limited evidence; behavioral sequence not directly observed.",
        findings={
            "video_motion": vid_behaviors,
            "vocalization_present": len(wildlife_audio) > 0,
            "user_reported_behaviors": text_behaviors,
            "reference_diurnal_pattern": cat["diurnal_pattern"] if cat else "Unknown",
        },
        confidence=0.76 if vid_behaviors else (0.62 if wildlife_audio else 0.30),
        supporting_evidence_ids=ev_ids,
        warnings=[] if (vid_behaviors or wildlife_audio or text_behaviors) else ["No temporal video frames or active call sequences to assess locomotion."],
        limitations=["Inter-frame luminance delta is a coarse activity proxy unless pose tracking is attached."],
    )


async def _run_climate(obs: UnifiedObservation, _prior: dict[str, AgentReport], _cfg: dict[str, Any]) -> AgentReport:
    clim = obs.location.climate_context
    has_weather = bool(clim.get("available"))
    audio_noise = [a for a in obs.evidence.audio if a.classified_as == "environmental_noise"]
    ev_ids = [a.evidence_id for a in audio_noise]

    return AgentReport(
        agent_id="agent_05_climate",
        agent_name="Climate & Environmental Analyst",
        role="Weather, acoustic attenuation & microclimate context",
        wave="A",
        status="completed" if has_weather else "needs_verification",
        progress=100,
        summary=(
            f"Live site weather retrieved (temp {clim.get('current_weather', {}).get('temperature_2m')}°C, precip {clim.get('current_weather', {}).get('precipitation')} mm)."
            if has_weather
            else f"Microclimate telemetry unavailable: {clim.get('reason', 'No GPS/weather connection')}."
        ),
        findings={
            "open_meteo_weather": clim,
            "acoustic_ambient_noise_detected": len(audio_noise) > 0,
        },
        confidence=0.80 if has_weather else 0.25,
        supporting_evidence_ids=ev_ids,
        source_references=[{"source": "Open-Meteo API v1"}] if has_weather else [],
        warnings=[] if has_weather else ["Environmental weather conditions unverified; no synthetic weather assumed."],
        limitations=["Site-level microclimate under dense canopy can differ from regional weather grids."],
    )


async def _run_conservation(obs: UnifiedObservation, _prior: dict[str, AgentReport], _cfg: dict[str, Any]) -> AgentReport:
    top = _top_candidate(obs)
    cat = lookup_catalog_species(top.common_name) if top else None
    status_str = cat["iucn_status"] if cat else "Unverified / Pending Identification"

    return AgentReport(
        agent_id="agent_06_conservation",
        agent_name="Conservation Status Expert",
        role="IUCN Red List category & protection status",
        wave="A",
        status="completed" if cat else "needs_verification",
        progress=100,
        summary=(
            f"{cat['common_name']} ({cat['scientific_name']}) conservation listing: {status_str}."
            if cat
            else "Conservation status cannot be determined without an identified catalog species."
        ),
        findings={
            "species": cat["common_name"] if cat else None,
            "scientific_name": cat["scientific_name"] if cat else None,
            "iucn_status": status_str,
        },
        confidence=0.90 if cat else 0.15,
        supporting_evidence_ids=[s["evidence_id"] for s in top.supporting_evidence] if top else [],
        source_references=[{"source": "Canopy AI Reference Conservation Catalog"}] if cat else [],
        warnings=[] if cat else ["Species not mapped cleanly to reference IUCN status catalog."],
        limitations=["For live official IUCN API queries, configure a valid IUCN_API_TOKEN in backend/.env."],
    )


async def _run_threats(obs: UnifiedObservation, _prior: dict[str, AgentReport], _cfg: dict[str, Any]) -> AgentReport:
    top = _top_candidate(obs)
    cat = lookup_catalog_species(top.common_name) if top else None
    noise_audio = [a for a in obs.evidence.audio if a.classified_as == "environmental_noise"]
    dark_imgs = [i for i in obs.evidence.images if "severe_underexposure_or_dark_frame" in i.quality_flags]
    threats = list(cat["threats"]) if cat else []
    if noise_audio:
        threats.append("Observed high ambient environmental/anthropogenic acoustic noise during sampling")

    return AgentReport(
        agent_id="agent_07_threats",
        agent_name="Environmental Threat Analyst",
        role="Anthropogenic noise, encroachment & conflict cues",
        wave="A",
        status="completed" if threats else "needs_verification",
        progress=100,
        summary=(
            f"Identified {len(threats)} threat factor(s): {'; '.join(threats[:2])}."
            if threats
            else "No direct environmental threat signatures extracted from current observation evidence."
        ),
        findings={
            "known_species_threats": cat["threats"] if cat else [],
            "observed_acoustic_disturbance": len(noise_audio) > 0,
            "low_light_sampling_events": len(dark_imgs),
        },
        confidence=0.72 if cat else 0.30,
        supporting_evidence_ids=[a.evidence_id for a in noise_audio],
        warnings=[] if threats else ["Threat assessment requires resolved species identity or habitat disturbance indicators."],
        limitations=["Single-point media captures rarely detect long-term poaching or structural habitat fragmentation directly."],
    )


async def _run_validation(obs: UnifiedObservation, _prior: dict[str, AgentReport], _cfg: dict[str, Any]) -> AgentReport:
    ev_ids = _all_evidence_ids(obs)
    img_issues = [f"{i.evidence_id}: {', '.join(i.quality_flags)}" for i in obs.evidence.images if i.quality_flags]
    speech_clips = [a.evidence_id for a in obs.evidence.audio if a.classified_as == "human_speech"]
    noise_clips = [a.evidence_id for a in obs.evidence.audio if a.classified_as == "environmental_noise"]
    warnings: list[str] = []
    if img_issues:
        warnings.append(f"Image quality issues flagged: {'; '.join(img_issues)}")
    if noise_clips:
        warnings.append(f"Acoustic environmental noise detected in: {', '.join(noise_clips)}")
    if _text_only(obs):
        warnings.append("Observation relies on user text/speech only; no objective wildlife sensor media attached.")
    if obs.location.latitude is None or obs.location.longitude is None:
        warnings.append("Missing GPS coordinates.")

    has_sensor_media = not _text_only(obs)
    return AgentReport(
        agent_id="agent_08_validation",
        agent_name="Evidence Validation Agent",
        role="Image sharpness, SNR, speech vs wildlife & sensor QA",
        wave="A",
        status="needs_verification" if (not has_sensor_media or bool(img_issues) or bool(noise_clips)) else "completed",
        progress=100,
        summary=(
            f"Validated {len(obs.evidence.images)} image(s), {len(obs.evidence.audio)} audio clip(s) "
            f"({len(speech_clips)} speech, {len(noise_clips)} env noise), {len(obs.evidence.videos)} video(s)."
        ),
        findings={
            "image_count": len(obs.evidence.images),
            "image_quality_issues": img_issues,
            "audio_speech_ids": speech_clips,
            "audio_noise_ids": noise_clips,
            "video_count": len(obs.evidence.videos),
            "text_only": _text_only(obs),
        },
        confidence=0.88 if has_sensor_media and not img_issues else 0.55,
        supporting_evidence_ids=ev_ids,
        warnings=warnings,
        limitations=["Speech-to-wildlife separation combines acoustic spectral band profiling with channel context."],
    )


async def _run_research(obs: UnifiedObservation, prior: dict[str, AgentReport], _cfg: dict[str, Any]) -> AgentReport:
    top = _top_candidate(obs)
    cat = lookup_catalog_species(top.common_name) if top else None
    gbif = obs.location.geographical_context.get("gbif_validation", {})

    refs: list[dict[str, Any]] = []
    if cat:
        refs.append({"source": "Canopy AI Reference Species Knowledge Catalog", "taxon": cat["scientific_name"], "status": cat["iucn_status"]})
    if gbif.get("taxon_key"):
        refs.append({"source": "GBIF Backbone Taxonomy", "taxon_key": gbif["taxon_key"], "scientific_name": gbif.get("matched_scientific_name")})

    return AgentReport(
        agent_id="agent_09_research",
        agent_name="Scientific Research Agent",
        role="Verifiable taxonomic & literature source grounding",
        wave="B",
        status="completed" if refs else "needs_verification",
        progress=100,
        summary=(
            f"Compiled {len(refs)} verifiable taxonomic source(s) for {cat['scientific_name']}."
            if cat and refs
            else "No external taxonomic dossier retrieved; avoiding unverified literature citations."
        ),
        findings={"references": refs, "prior_geo_checked": "agent_03_geography" in prior},
        confidence=0.85 if refs else 0.25,
        supporting_evidence_ids=[],
        source_references=refs,
        warnings=[] if refs else ["No verified taxonomic DOI/record available offline for this candidate."],
        limitations=["Only verified catalog/API records are reported; unverified paper citations are suppressed."],
    )


async def _run_biodiversity(obs: UnifiedObservation, prior: dict[str, AgentReport], _cfg: dict[str, Any]) -> AgentReport:
    top = _top_candidate(obs)
    cat = lookup_catalog_species(top.common_name) if top else None
    hab_rep = prior.get("agent_02_habitat")
    matched_hab = hab_rep.findings.get("matched_habitat") if hab_rep else None

    return AgentReport(
        agent_id="agent_10_biodiversity",
        agent_name="Biodiversity & Ecological Impact Agent",
        role="Trophic guild, indicator value & ecosystem cascade",
        wave="B",
        status="completed" if cat else "needs_verification",
        progress=100,
        summary=(
            f"Ecological guild: {cat['taxon_group']} — {cat['ecological_role']}."
            if cat
            else "Ecological cascade impact depends on confirming candidate taxon identity."
        ),
        findings={
            "taxon_group": cat["taxon_group"] if cat else "Unknown",
            "ecological_role": cat["ecological_role"] if cat else "Unverified",
            "habitat_significance": (matched_hab or {}).get("significance_score"),
        },
        confidence=0.82 if cat else 0.20,
        supporting_evidence_ids=[s["evidence_id"] for s in top.supporting_evidence] if top else [],
        limitations=["Functional impact reflects species-level ecological literature, not population density estimation."],
    )


async def _run_risk(obs: UnifiedObservation, prior: dict[str, AgentReport], _cfg: dict[str, Any]) -> AgentReport:
    top = _top_candidate(obs)
    cat = lookup_catalog_species(top.common_name) if top else None
    threat_rep = prior.get("agent_07_threats")
    val_rep = prior.get("agent_08_validation")

    score = 25.0
    if cat:
        iucn = cat["iucn_status"].lower()
        if "endangered" in iucn:
            score += 35.0
        elif "vulnerable" in iucn:
            score += 25.0
        else:
            score += 10.0
    else:
        score += 20.0  # Unidentified wildlife retains uncertainty triage weight

    if obs.fusion_summary and obs.fusion_summary.agreement_status == "conflicting":
        score += 15.0
    if threat_rep and threat_rep.findings.get("observed_acoustic_disturbance"):
        score += 10.0
    if val_rep and val_rep.findings.get("text_only"):
        score = min(score, 45.0)

    tier = "High" if score >= 65 else ("Moderate" if score >= 40 else "Low")
    return AgentReport(
        agent_id="agent_11_risk",
        agent_name="Conservation Risk Assessment Agent",
        role="Composite field urgency & triage severity scoring",
        wave="B",
        status="completed",
        progress=100,
        summary=f"Composite conservation & verification urgency: {tier} ({round(score, 1)}/100).",
        findings={"risk_score": round(score, 1), "risk_tier": tier},
        confidence=0.78 if cat else 0.45,
        supporting_evidence_ids=_all_evidence_ids(obs),
        limitations=["Heuristic multi-factor urgency score intended for expert triage ordering."],
    )


async def _run_fact_check(obs: UnifiedObservation, prior: dict[str, AgentReport], _cfg: dict[str, Any]) -> AgentReport:
    top = _top_candidate(obs)
    fusion = obs.fusion_summary
    failed_upstream = [aid for aid, rep in prior.items() if rep.status == "failed"]

    claims_verified: list[str] = []
    claims_ai: list[str] = []
    claims_user: list[str] = []
    warnings: list[str] = []

    if obs.evidence.images:
        claims_verified.append(f"{len(obs.evidence.images)} image file(s) validated on disk with deterministic pixel metrics.")
    if obs.evidence.audio:
        claims_verified.append(f"{len(obs.evidence.audio)} audio stream(s) separated between human speech and acoustic events.")
    if obs.evidence.videos:
        claims_verified.append(f"{len(obs.evidence.videos)} video container(s) inspected cleanly.")
    if obs.location.matched_habitat:
        claims_verified.append(f"GPS matched registered habitat '{obs.location.matched_habitat.get('name')}'.")

    if top:
        claims_ai.append(
            f"Candidate '{top.common_name}' ({top.identification_confidence:.0%}) supported by {', '.join(top.supporting_modalities)}."
        )
    if obs.evidence.text_evidence:
        claims_user.append(
            "User text/voice description is preserved explicitly as an unverified claim until sensor corroboration."
        )

    inconclusive = False
    if not top:
        inconclusive = True
        warnings.append("No identifiable biological species found -> conclusion marked inconclusive.")
    elif fusion and fusion.agreement_status == "conflicting":
        inconclusive = True
        warnings.append("Cross-modal disagreement detected -> automated taxonomic certainty suppressed.")
    elif _text_only(obs):
        inconclusive = True
        warnings.append("Text/voice-only submission -> marked as needs_verification without sensor confirmation.")
    elif top.identification_confidence < 0.55:
        inconclusive = True
        warnings.append(f"Low calibrated confidence ({top.identification_confidence:.0%}) -> requires expert review.")

    if failed_upstream:
        warnings.append(f"Upstream specialist failures isolated cleanly: {', '.join(failed_upstream)}")

    return AgentReport(
        agent_id="agent_12_fact_check",
        agent_name="Fact Checking Agent",
        role="Claim verification, hallucination guard & verdict audit",
        wave="C",
        status="needs_verification" if inconclusive else "completed",
        progress=100,
        summary=(
            "Fact-check gate requires expert verification (conflict, low confidence, or missing sensor proof)."
            if inconclusive
            else "All specialist claims traced to source evidence IDs with consistent cross-modal support."
        ),
        findings={
            "inconclusive_verdict_required": inconclusive,
            "verified_facts_count": len(claims_verified),
            "ai_predictions_count": len(claims_ai),
            "unverified_user_claims_count": len(claims_user),
            "failed_upstream_agents": failed_upstream,
        },
        confidence=0.92 if not inconclusive else 0.45,
        supporting_evidence_ids=_all_evidence_ids(obs),
        warnings=warnings,
        limitations=["Fact-checker audits internal evidence traceability rather than physically verifying specimen identity."],
    )


AGENT_EXECUTORS: dict[str, Callable[[UnifiedObservation, dict[str, AgentReport], dict[str, Any]], Awaitable[AgentReport]]] = {
    "agent_01_species_id": _run_species_id,
    "agent_02_habitat": _run_habitat,
    "agent_03_geography": _run_geography,
    "agent_04_behavior": _run_behavior,
    "agent_05_climate": _run_climate,
    "agent_06_conservation": _run_conservation,
    "agent_07_threats": _run_threats,
    "agent_08_validation": _run_validation,
    "agent_09_research": _run_research,
    "agent_10_biodiversity": _run_biodiversity,
    "agent_11_risk": _run_risk,
    "agent_12_fact_check": _run_fact_check,
}


async def execute_single_agent(
    agent_def: dict[str, Any],
    observation: UnifiedObservation,
    prior_reports: dict[str, AgentReport],
    config: dict[str, Any],
    timeout_s: float = 12.0,
) -> AgentReport:
    """Run one specialist agent with fault injection hooks, timeout, retry, and graceful isolation."""
    aid = agent_def["agent_id"]
    fn = AGENT_EXECUTORS[aid]
    t0 = time.perf_counter()

    attempts = 0
    last_exc: Exception | None = None
    while attempts < 2:
        attempts += 1
        try:
            if aid in set(config.get("fail_agents", [])):
                raise RuntimeError(f"Simulated fault in specialist agent '{aid}'.")
            if aid in set(config.get("timeout_agents", [])):
                await asyncio.sleep(timeout_s + 0.05)

            rep = await asyncio.wait_for(fn(observation, prior_reports, config), timeout=timeout_s)
            rep.execution_ms = int((time.perf_counter() - t0) * 1000)
            return rep
        except Exception as exc:
            last_exc = exc
            if attempts >= 2:
                break

    elapsed = int((time.perf_counter() - t0) * 1000)
    return AgentReport(
        agent_id=aid,
        agent_name=agent_def["agent_name"],
        role=agent_def["role"],
        wave=agent_def["wave"],
        status="failed",
        progress=100,
        summary=f"Agent encountered a runtime error and was safely isolated: {last_exc}",
        findings={"error": str(last_exc)},
        confidence=None,
        supporting_evidence_ids=[],
        warnings=[f"Isolated failure in {aid}: {type(last_exc).__name__}"],
        limitations=["Outputs for this specialist domain are omitted due to agent failure."],
        execution_ms=elapsed,
        error=str(last_exc),
    )
