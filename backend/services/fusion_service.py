"""Cross-modal evidence fusion service (audio + camera-trap image)."""

import math
import uuid
from typing import Any, Optional

from sqlalchemy.orm import Session

from models import Alert, Observation
from services.habitat_service import haversine_meters
from services.priority_service import apply_priority_to_observation


def _primary_detection_summary(obs: Observation) -> dict[str, Any]:
    if not obs.detections:
        return {
            "observation_id": obs.id,
            "predicted_label": "No Detection",
            "signal_class": "uncertain",
            "confidence": 0.0,
            "is_unknown_candidate": False,
            "model_name": None,
            "is_simulated": obs.is_simulated_prediction,
        }
    det = max(obs.detections, key=lambda d: d.confidence)
    return {
        "observation_id": obs.id,
        "detection_id": det.id,
        "predicted_label": det.predicted_label,
        "signal_class": det.signal_class,
        "confidence": round(float(det.confidence), 4),
        "is_unknown_candidate": det.is_unknown_candidate,
        "model_name": det.model_name,
        "is_simulated": det.is_simulated,
    }


def fuse_observations(
    db: Session,
    *,
    audio_observation_id: int,
    image_observation_id: int,
    max_time_diff_minutes: int = 30,
    max_distance_meters: float = 250.0,
    require_matching_metadata: bool = True,
    notes: Optional[str] = None,
) -> dict[str, Any]:
    """Combine audio and image evidence ONLY when metadata supports the same observation event."""
    audio_obs = db.get(Observation, audio_observation_id)
    image_obs = db.get(Observation, image_observation_id)

    if audio_obs is None or image_obs is None:
        raise ValueError("Both audio_observation_id and image_observation_id must exist.")
    if audio_obs.observation_type != "audio":
        raise ValueError(f"Observation {audio_observation_id} is type '{audio_obs.observation_type}', expected 'audio'.")
    if image_obs.observation_type != "image":
        raise ValueError(f"Observation {image_observation_id} is type '{image_obs.observation_type}', expected 'image'.")

    # Evaluate metadata alignment.
    same_event_group = (
        bool(audio_obs.event_group_id)
        and audio_obs.event_group_id == image_obs.event_group_id
    )
    time_diff_minutes = abs((audio_obs.observed_at - image_obs.observed_at).total_seconds()) / 60.0
    time_ok = time_diff_minutes <= max_time_diff_minutes

    distance_meters: Optional[float] = None
    distance_ok: Optional[bool] = None
    if (
        audio_obs.latitude is not None
        and audio_obs.longitude is not None
        and image_obs.latitude is not None
        and image_obs.longitude is not None
    ):
        distance_meters = round(
            haversine_meters(audio_obs.latitude, audio_obs.longitude, image_obs.latitude, image_obs.longitude), 2
        )
        distance_ok = distance_meters <= max_distance_meters

    metadata_matched = same_event_group or (time_ok and (distance_ok is True))
    if require_matching_metadata and not metadata_matched:
        raise ValueError(
            "Observations do not have supporting metadata to confirm the same event "
            f"(time_diff={time_diff_minutes:.1f} min, max={max_time_diff_minutes} min; "
            f"distance={distance_meters} m, max={max_distance_meters} m; "
            f"same_event_group={same_event_group}). Refusing to fuse unrelated recordings/images."
        )

    audio_pred = _primary_detection_summary(audio_obs)
    image_pred = _primary_detection_summary(image_obs)

    a_lbl = audio_pred["predicted_label"].strip().lower()
    i_lbl = image_pred["predicted_label"].strip().lower()
    a_conf = float(audio_pred["confidence"])
    i_conf = float(image_pred["confidence"])
    a_unk = bool(audio_pred["is_unknown_candidate"])
    i_unk = bool(image_pred["is_unknown_candidate"])

    flagged_reason: Optional[str] = None
    if a_unk and i_unk:
        agreement = "both_unknown"
        # Independent low-confidence detections: use noisy-OR only to express event-level biological presence uncertainty.
        combined_confidence = round(min(0.65, (a_conf + i_conf) / 2.0), 4)
        method = "average_capped_for_unidentified_candidates"
        status = "unknown_candidate"
        flagged_reason = "Both audio and image observations are unidentified candidates; requires expert verification."
    elif a_lbl == i_lbl and not a_unk and not i_unk:
        agreement = "agree"
        # Noisy-OR fusion assumes partial conditional independence across acoustic and visual modalities.
        combined_confidence = round(1.0 - (1.0 - a_conf) * (1.0 - i_conf), 4)
        method = "noisy_or_independent_modalities"
        status = "known_species"
    else:
        agreement = "conflict"
        # Conservative geometric mean penalizes conflicting predictions instead of inflating confidence.
        combined_confidence = round(math.sqrt(max(0.0, a_conf * i_conf)) * 0.85, 4)
        method = "penalized_geometric_mean_due_to_conflict"
        status = "uncertain"
        flagged_reason = (
            f"Audio predicted '{audio_pred['predicted_label']}' ({a_conf:.2f}) while image predicted "
            f"'{image_pred['predicted_label']}' ({i_conf:.2f})."
        )

    metadata_match = {
        "metadata_matched": metadata_matched,
        "same_event_group": same_event_group,
        "time_diff_minutes": round(time_diff_minutes, 2),
        "distance_meters": distance_meters,
        "time_within_threshold": time_ok,
        "distance_within_threshold": distance_ok,
    }

    fused_code = f"FUS-{uuid.uuid4().hex[:8].upper()}"
    fused_obs = Observation(
        observation_code=fused_code,
        observation_type="fused",
        status=status,
        source_sensor_id=audio_obs.source_sensor_id or image_obs.source_sensor_id,
        event_group_id=audio_obs.event_group_id or image_obs.event_group_id or fused_code,
        primary_species_id=audio_obs.primary_species_id if agreement == "agree" else None,
        habitat_id=audio_obs.habitat_id or image_obs.habitat_id,
        latitude=audio_obs.latitude if audio_obs.latitude is not None else image_obs.latitude,
        longitude=audio_obs.longitude if audio_obs.longitude is not None else image_obs.longitude,
        observed_at=min(audio_obs.observed_at, image_obs.observed_at),
        overall_confidence=combined_confidence,
        fusion_summary={
            "metadata_matched": metadata_matched,
            "metadata_match": metadata_match,
            "agreement": agreement,
            "audio_prediction": audio_pred,
            "image_prediction": image_pred,
            "combined_confidence": combined_confidence,
            "combined_confidence_method": method,
            "flagged_reason": flagged_reason,
        },
        notes=notes,
        is_demo_data=audio_obs.is_demo_data and image_obs.is_demo_data,
        is_simulated_prediction=audio_obs.is_simulated_prediction or image_obs.is_simulated_prediction,
    )
    db.add(fused_obs)
    db.flush()

    priority = apply_priority_to_observation(db, fused_obs)

    if status in {"unknown_candidate", "uncertain"}:
        db.add(
            Alert(
                observation_id=fused_obs.id,
                severity="high" if priority.priority_score >= 55.0 else "medium",
                title=f"Cross-Modal Review Required ({fused_code})",
                message=flagged_reason or "Fused observation flagged for expert verification.",
                alert_type="cross_modal_review",
                is_demo_data=fused_obs.is_demo_data,
            )
        )

    db.commit()
    db.refresh(fused_obs)

    return {
        "fused_observation_id": fused_obs.id,
        "fused_observation_code": fused_obs.observation_code,
        "status": fused_obs.status,
        "metadata_match": metadata_match,
        "agreement": agreement,
        "audio_prediction": audio_pred,
        "image_prediction": image_pred,
        "combined_confidence": combined_confidence,
        "combined_confidence_method": method,
        "flagged_reason": flagged_reason,
        "priority": priority,
    }
