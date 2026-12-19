"""Ecological priority scoring service (0-100 scale).

Weights:
- Identification uncertainty:       35%
- Recurrence of similar detections: 25%
- Habitat significance:             20%
- Supporting cross-modal evidence:  20%

Missing evidence is kept explicit and contributes 0.0 rather than being assumed important.
"""

from typing import Optional

from sqlalchemy.orm import Session

from models import DiscoveryCluster, Habitat, Observation
from schemas import PriorityFactorDetail, PriorityResult

WEIGHT_UNCERTAINTY = 35.0
WEIGHT_RECURRENCE = 25.0
WEIGHT_HABITAT = 20.0
WEIGHT_CROSS_MODAL = 20.0


def _categorize(score: float) -> str:
    if score >= 75.0:
        return "critical"
    if score >= 55.0:
        return "high"
    if score >= 30.0:
        return "medium"
    return "low"


def calculate_priority_score(
    *,
    confidence: Optional[float],
    signal_class: str,
    is_unknown_candidate: bool,
    recurrence_score: Optional[float] = None,
    habitat_significance: Optional[float] = None,
    has_supporting_cross_modal: Optional[bool] = None,
    cross_modal_agreement: Optional[str] = None,
) -> PriorityResult:
    """Compute a transparent, reproducible priority score between 0 and 100."""
    # Environmental noise receives zero ecological priority.
    if signal_class == "environmental_noise":
        zero_factors = {
            "identification_uncertainty": PriorityFactorDetail(
                weight=WEIGHT_UNCERTAINTY,
                raw_value=0.0,
                weighted_contribution=0.0,
                evidence_available=True,
                note="Classified as environmental noise; excluded from wildlife priority ranking.",
            ),
            "recurrence": PriorityFactorDetail(
                weight=WEIGHT_RECURRENCE,
                raw_value=None,
                weighted_contribution=0.0,
                evidence_available=False,
                note="Not evaluated for environmental noise.",
            ),
            "habitat_significance": PriorityFactorDetail(
                weight=WEIGHT_HABITAT,
                raw_value=habitat_significance,
                weighted_contribution=0.0,
                evidence_available=habitat_significance is not None,
                note="Not applied to environmental noise.",
            ),
            "cross_modal_evidence": PriorityFactorDetail(
                weight=WEIGHT_CROSS_MODAL,
                raw_value=None,
                weighted_contribution=0.0,
                evidence_available=False,
                note="Not evaluated for environmental noise.",
            ),
        }
        return PriorityResult(
            priority_score=0.0,
            priority_category="low",
            scoring_explanation="Environmental noise detection; no ecological investigation required.",
            factors=zero_factors,
        )

    # 1. Identification uncertainty (35%)
    if confidence is not None:
        raw_uncertainty = max(0.0, min(1.0, 1.0 - confidence))
        if is_unknown_candidate:
            raw_uncertainty = max(raw_uncertainty, 0.55)
        u_contrib = raw_uncertainty * WEIGHT_UNCERTAINTY
        u_available = True
        u_note = (
            f"Derived from model confidence {confidence:.2f} "
            f"(unknown candidate flag={is_unknown_candidate})."
        )
    else:
        raw_uncertainty = None
        u_contrib = 0.0
        u_available = False
        u_note = "Missing confidence evidence; contributes 0.0 (not treated as proof of novelty)."

    # 2. Recurrence of similar detections (25%)
    if recurrence_score is not None:
        raw_recurrence = max(0.0, min(1.0, recurrence_score))
        r_contrib = raw_recurrence * WEIGHT_RECURRENCE
        r_available = True
        r_note = f"Cluster/history recurrence score={raw_recurrence:.2f}."
    else:
        raw_recurrence = None
        r_contrib = 0.0
        r_available = False
        r_note = "No recurring cluster evidence available yet; contributes 0.0."

    # 3. Habitat significance (20%)
    if habitat_significance is not None:
        raw_habitat = max(0.0, min(1.0, habitat_significance))
        h_contrib = raw_habitat * WEIGHT_HABITAT
        h_available = True
        h_note = f"Ecological habitat significance score={raw_habitat:.2f} from stored habitat record."
    else:
        raw_habitat = None
        h_contrib = 0.0
        h_available = False
        h_note = "Habitat significance data unavailable; contributes 0.0 rather than assuming importance."

    # 4. Supporting cross-modal evidence (20%)
    if has_supporting_cross_modal is None:
        raw_cm = None
        cm_contrib = 0.0
        cm_available = False
        cm_note = "Single-modality observation; no paired cross-modal evidence submitted."
    elif has_supporting_cross_modal:
        if cross_modal_agreement == "agree":
            raw_cm = 1.0
            cm_note = "Paired audio and image observations agree on the detection."
        elif cross_modal_agreement == "both_unknown":
            raw_cm = 0.85
            cm_note = "Both audio and image observations independently flag an unidentified biological candidate."
        elif cross_modal_agreement == "conflict":
            raw_cm = 0.7
            cm_note = "Paired audio and image observations conflict and merit expert review."
        else:
            raw_cm = 0.6
            cm_note = "Paired cross-modal evidence is attached."
        cm_contrib = raw_cm * WEIGHT_CROSS_MODAL
        cm_available = True
    else:
        raw_cm = 0.0
        cm_contrib = 0.0
        cm_available = True
        cm_note = "Cross-modal metadata did not support pairing."

    total = round(min(100.0, max(0.0, u_contrib + r_contrib + h_contrib + cm_contrib)), 2)
    category = _categorize(total)

    missing_factors = [
        name
        for name, available in [
            ("uncertainty", u_available),
            ("recurrence", r_available),
            ("habitat significance", h_available),
            ("cross-modal evidence", cm_available),
        ]
        if not available
    ]
    explanation = f"Score {total:.1f}/100 ({category})."
    if missing_factors:
        explanation += f" Missing evidence (scored as 0): {', '.join(missing_factors)}."
    else:
        explanation += " All four evidence factors were available."

    factors = {
        "identification_uncertainty": PriorityFactorDetail(
            weight=WEIGHT_UNCERTAINTY,
            raw_value=round(raw_uncertainty, 4) if raw_uncertainty is not None else None,
            weighted_contribution=round(u_contrib, 2),
            evidence_available=u_available,
            note=u_note,
        ),
        "recurrence": PriorityFactorDetail(
            weight=WEIGHT_RECURRENCE,
            raw_value=round(raw_recurrence, 4) if raw_recurrence is not None else None,
            weighted_contribution=round(r_contrib, 2),
            evidence_available=r_available,
            note=r_note,
        ),
        "habitat_significance": PriorityFactorDetail(
            weight=WEIGHT_HABITAT,
            raw_value=round(raw_habitat, 4) if raw_habitat is not None else None,
            weighted_contribution=round(h_contrib, 2),
            evidence_available=h_available,
            note=h_note,
        ),
        "cross_modal_evidence": PriorityFactorDetail(
            weight=WEIGHT_CROSS_MODAL,
            raw_value=round(raw_cm, 4) if raw_cm is not None else None,
            weighted_contribution=round(cm_contrib, 2),
            evidence_available=cm_available,
            note=cm_note,
        ),
    }

    return PriorityResult(
        priority_score=total,
        priority_category=category,  # type: ignore[arg-type]
        scoring_explanation=explanation,
        factors=factors,
    )


def apply_priority_to_observation(db: Session, observation: Observation) -> PriorityResult:
    """Recompute and persist priority score on an observation using its current DB relations."""
    habitat_sig: Optional[float] = None
    if observation.habitat_id:
        habitat = db.get(Habitat, observation.habitat_id)
        if habitat is not None:
            habitat_sig = habitat.significance_score

    recurrence: Optional[float] = None
    signal_class = "biological"
    is_unknown = observation.status == "unknown_candidate"

    if observation.detections:
        primary_det = min(observation.detections, key=lambda d: d.confidence) if is_unknown else max(
            observation.detections, key=lambda d: d.confidence
        )
        signal_class = primary_det.signal_class
        is_unknown = any(d.is_unknown_candidate for d in observation.detections)
        cluster_ids = [d.cluster_id for d in observation.detections if d.cluster_id is not None]
        if cluster_ids:
            cluster = db.get(DiscoveryCluster, cluster_ids[0])
            if cluster is not None:
                recurrence = cluster.recurrence_score

    if observation.status == "environmental_noise":
        signal_class = "environmental_noise"

    has_cm: Optional[bool] = None
    cm_agreement: Optional[str] = None
    if observation.fusion_summary:
        has_cm = bool(observation.fusion_summary.get("metadata_matched", False))
        cm_agreement = observation.fusion_summary.get("agreement")

    result = calculate_priority_score(
        confidence=observation.overall_confidence,
        signal_class=signal_class,
        is_unknown_candidate=is_unknown,
        recurrence_score=recurrence,
        habitat_significance=habitat_sig,
        has_supporting_cross_modal=has_cm,
        cross_modal_agreement=cm_agreement,
    )

    observation.priority_score = result.priority_score
    observation.priority_category = result.priority_category
    observation.priority_explanation = result.scoring_explanation
    observation.priority_factors = {k: v.model_dump() for k, v in result.factors.items()}
    db.add(observation)
    db.flush()
    return result
