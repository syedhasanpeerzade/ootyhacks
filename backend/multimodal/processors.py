"""Independent modality processors for camera, photo, animal audio, voice speech, video, text, and GPS."""

from __future__ import annotations

import math
import re
import struct
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageStat

from services import audio_service, image_service

from . import (
    ALLOWED_AUDIO_EXTS,
    ALLOWED_IMAGE_EXTS,
    ALLOWED_VIDEO_EXTS,
    MAX_AUDIO_BYTES,
    MAX_IMAGE_BYTES,
    MAX_VIDEO_BYTES,
    MAX_VIDEO_FRAMES,
    UPLOADS_DIR,
)
from .providers import (
    OFFLINE_SPECIES_CATALOG,
    analyze_bytes_with_gemini,
    fetch_gbif_species_and_occurrences,
    fetch_open_meteo_context,
    lookup_catalog_species,
)
from .schemas import (
    AudioEvidenceItem,
    ImageEvidenceItem,
    LocationContext,
    TextObservationEvidence,
    VideoEvidenceItem,
)


def _safe_filename(orig: str, ext_default: str) -> str:
    ext = Path(orig or f"file{ext_default}").suffix.lower() or ext_default
    return f"mm_{uuid.uuid4().hex[:12]}{ext}"


def _assess_image_quality(img: Image.Image) -> tuple[list[str], float, dict[str, Any]]:
    """Compute blur score (Laplacian variance), exposure, and color statistics."""
    w, h = img.size
    rgb = img.convert("RGB")
    stat = ImageStat.Stat(rgb)
    mean_lum = sum(stat.mean) / 3.0

    # Downsample to compute fast 2D Laplacian edge variance (sharpness proxy)
    gray = np.asarray(rgb.convert("L").resize((min(w, 320), min(h, 320))), dtype=np.float32)
    lap = (
        gray[:-2, 1:-1]
        + gray[2:, 1:-1]
        + gray[1:-1, :-2]
        + gray[1:-1, 2:]
        - 4.0 * gray[1:-1, 1:-1]
    )
    blur_var = float(np.var(lap))

    flags: list[str] = []
    score = 1.0
    if w < 160 or h < 160:
        flags.append("low_resolution")
        score -= 0.25
    if blur_var < 35.0:
        flags.append("motion_or_focus_blur")
        score -= 0.25
    if mean_lum < 32.0:
        flags.append("severe_underexposure_or_dark_frame")
        score -= 0.20
    elif mean_lum > 235.0:
        flags.append("overexposed_highlights")
        score -= 0.15

    traits = {
        "resolution": f"{w}x{h}",
        "mean_brightness": round(mean_lum, 1),
        "sharpness_laplacian_var": round(blur_var, 1),
        "rgb_means": [round(x, 1) for x in stat.mean],
    }
    return flags, round(max(0.1, score), 3), traits


async def process_image_evidence(
    *,
    raw_bytes: bytes,
    filename: str,
    source_channel: str,
    evidence_id: str,
    allow_network: bool,
    api_usage: dict[str, Any],
) -> ImageEvidenceItem:
    """Validate, persist, inspect quality, and classify one image or live camera capture."""
    ext = Path(filename or "capture.jpg").suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        raise ValueError(f"Unsupported image extension '{ext}'. Allowed: {sorted(ALLOWED_IMAGE_EXTS)}")
    if not raw_bytes or len(raw_bytes) > MAX_IMAGE_BYTES:
        raise ValueError(f"Image '{filename}' is empty or exceeds {MAX_IMAGE_BYTES // (1024 * 1024)} MB limit.")

    img_dir = UPLOADS_DIR / "images"
    img_dir.mkdir(parents=True, exist_ok=True)
    stored_name = _safe_filename(filename, ext)
    dest = img_dir / stored_name
    dest.write_bytes(raw_bytes)

    try:
        with Image.open(dest) as opened:
            opened.verify()
        with Image.open(dest) as img:
            w, h = img.size
            flags, quality_score, traits = _assess_image_quality(img)
            # Reuse existing image detector adapter cleanly
            adapter = image_service.DemoImageDetectorAdapter()
            dets = adapter.detect(img, filename or stored_name)
    except Exception as exc:
        dest.unlink(missing_ok=True)
        raise ValueError(f"Invalid or corrupted image file '{filename}': {exc}") from exc

    # Optional Gemini Vision upgrade when API key configured and network enabled
    if allow_network:
        mime = "image/png" if ext == ".png" else ("image/webp" if ext == ".webp" else "image/jpeg")
        gem = await analyze_bytes_with_gemini(
            raw_bytes=raw_bytes,
            mime_type=mime,
            prompt_instruction="Identify the wildlife species in this camera/field photo and list observable visual traits and behaviors.",
            api_usage=api_usage,
        )
        if gem and gem.common_name and gem.common_name.lower() != "unknown":
            dets = [
                {
                    "predicted_label": gem.common_name,
                    "scientific_name": gem.scientific_name,
                    "taxon_group": gem.taxon_group,
                    "confidence": float(gem.confidence),
                    "signal_class": "biological",
                    "visual_traits": gem.visual_traits,
                    "behavior_cues": gem.behavior_cues,
                    "is_simulated": False,
                    "model_name": "Gemini Vision",
                }
            ]

    return ImageEvidenceItem(
        evidence_id=evidence_id,
        source_channel=source_channel,  # type: ignore[arg-type]
        filename=filename or stored_name,
        media_url=f"/media/images/{stored_name}",
        width=w,
        height=h,
        quality_flags=flags,
        quality_score=quality_score,
        visual_characteristics=traits,
        detections=dets,
    )


def _heuristically_extract_text_clues(text: str) -> dict[str, Any]:
    low = text.lower()
    matched_species: list[dict[str, Any]] = []
    for _k, sp in OFFLINE_SPECIES_CATALOG.items():
        hits = []
        for cue in sp["visual_cues"] + sp["acoustic_cues"] + sp["behavior_cues"]:
            if cue.lower() in low:
                hits.append(cue)
        if sp["common_name"].lower() in low or (sp["scientific_name"] or "").lower() in low:
            hits.append("explicit_name_mention")
        if hits:
            matched_species.append({
                "common_name": sp["common_name"],
                "scientific_name": sp["scientific_name"],
                "taxon_group": sp["taxon_group"],
                "matched_cues": sorted(set(hits)),
                "clue_score": round(min(0.65, 0.30 + 0.12 * len(hits)), 3),
            })

    habitats = [h for h in ("forest", "grassland", "wetland", "stream", "cliff", "savanna", "scrub") if h in low]
    behaviors = [
        b
        for b in ("foraging", "grazing", "calling", "singing", "whistling", "roosting", "hunting", "patrolling", "flying", "running", "climbing")
        if b in low
    ]
    return {
        "candidate_clues": sorted(matched_species, key=lambda x: x["clue_score"], reverse=True),
        "mentioned_habitats": habitats,
        "mentioned_behaviors": behaviors,
    }


async def process_audio_evidence(
    *,
    raw_bytes: bytes,
    filename: str,
    source_channel: str,
    evidence_id: str,
    provided_transcript: str | None,
    allow_network: bool,
    api_usage: dict[str, Any],
) -> AudioEvidenceItem:
    """Process animal sound vs human voice description independently while preserving original audio."""
    ext = Path(filename or "audio.wav").suffix.lower()
    if ext not in ALLOWED_AUDIO_EXTS:
        raise ValueError(f"Unsupported audio extension '{ext}'. Allowed: {sorted(ALLOWED_AUDIO_EXTS)}")
    if not raw_bytes or len(raw_bytes) > MAX_AUDIO_BYTES:
        raise ValueError(f"Audio '{filename}' is empty or exceeds {MAX_AUDIO_BYTES // (1024 * 1024)} MB limit.")

    aud_dir = UPLOADS_DIR / "audio"
    aud_dir.mkdir(parents=True, exist_ok=True)
    stored_name = _safe_filename(filename, ext)
    dest = aud_dir / stored_name
    dest.write_bytes(raw_bytes)

    features: dict[str, Any] = {}
    spectrogram_url: str | None = None
    try:
        features, _emb, waveform, sr = audio_service.extract_audio_features(dest)
        if waveform is not None and len(waveform) > 0:
            spec_dir = UPLOADS_DIR.parent / "generated" / "spectrograms"
            spec_dir.mkdir(parents=True, exist_ok=True)
            spec_name = f"spec_{stored_name}.png"
            generated = audio_service.generate_spectrogram(waveform, sr, spec_dir / spec_name)
            if generated:
                spectrogram_url = f"/media/spectrograms/{spec_name}"
    except Exception:
        features = {"note": "Container metadata only (non-PCM audio decoded client-side or via API)."}

    duration_s = float(features.get("duration_seconds") or 0.0) or None
    centroid = float(features.get("spectral_centroid_mean") or 0.0)
    zcr = float(features.get("zero_crossing_rate_mean") or 0.0)

    # Distinguish Human Speech vs Wildlife Sound vs Environmental Noise
    if source_channel == "voice_audio":
        classified_as = "human_speech"
    elif "speech" in (filename or "").lower() or "voice" in (filename or "").lower():
        classified_as = "human_speech"
    elif 280.0 <= centroid <= 1700.0 and 0.02 <= zcr <= 0.14 and provided_transcript:
        classified_as = "human_speech"
    else:
        # Run bioacoustic classifier on non-speech recordings
        adapter = audio_service.DemoAudioClassifierAdapter()
        pred = adapter.predict(features, filename or stored_name)
        sig_cls = pred.get("signal_class", "uncertain")
        if sig_cls == "environmental_noise":
            classified_as = "environmental_noise"
        elif sig_cls == "biological":
            classified_as = "wildlife_sound"
        else:
            classified_as = "uncertain"

    transcript = (provided_transcript or "").strip() or None
    transcript_source = "browser_web_speech_api" if transcript else None
    clues: list[dict[str, Any]] = []

    if allow_network:
        mime = "audio/wav" if ext == ".wav" else ("audio/webm" if ext == ".webm" else "audio/mpeg")
        gem_prompt = (
            "Transcribe the spoken human wildlife observation description and extract species clues."
            if classified_as == "human_speech"
            else "Classify the wildlife animal sound (bird/mammal/amphibian/insect) vs environmental noise."
        )
        gem = await analyze_bytes_with_gemini(
            raw_bytes=raw_bytes,
            mime_type=mime,
            prompt_instruction=gem_prompt,
            api_usage=api_usage,
        )
        if gem:
            if gem.speech_transcript and not transcript:
                transcript = gem.speech_transcript
                transcript_source = "gemini_audio_stt"
            if gem.signal_type in {"environmental_noise"}:
                classified_as = "environmental_noise"
            elif gem.common_name and gem.common_name.lower() != "unknown" and classified_as != "human_speech":
                classified_as = "wildlife_sound"
                clues.append({
                    "predicted_label": gem.common_name,
                    "scientific_name": gem.scientific_name,
                    "confidence": float(gem.confidence),
                    "source": "Gemini Audio",
                    "is_simulated": False,
                })

    if classified_as == "human_speech":
        if transcript:
            parsed_text = _heuristically_extract_text_clues(transcript)
            for item in parsed_text["candidate_clues"]:
                clues.append({
                    "predicted_label": item["common_name"],
                    "scientific_name": item["scientific_name"],
                    "confidence": item["clue_score"],
                    "source": "unverified_voice_transcript",
                    "is_simulated": False,
                    "matched_cues": item["matched_cues"],
                })
    elif not clues:
        adapter = audio_service.DemoAudioClassifierAdapter()
        pred = adapter.predict(features, filename or stored_name)
        if pred.get("signal_class") != "environmental_noise":
            clues.append({
                "predicted_label": pred["predicted_label"],
                "confidence": float(pred["confidence"]),
                "source": "DemoBioacousticAdapter",
                "is_simulated": True,
                "alternatives": pred.get("alternatives", []),
            })
        else:
            clues.append({
                "predicted_label": pred["predicted_label"],
                "confidence": float(pred["confidence"]),
                "signal_class": "environmental_noise",
                "source": "DemoBioacousticAdapter",
                "is_simulated": True,
            })

    return AudioEvidenceItem(
        evidence_id=evidence_id,
        source_channel=source_channel,  # type: ignore[arg-type]
        filename=filename or stored_name,
        media_url=f"/media/audio/{stored_name}",
        spectrogram_url=spectrogram_url,
        duration_seconds=duration_s,
        classified_as=classified_as,  # type: ignore[arg-type]
        speech_transcript=transcript,
        transcript_source=transcript_source,
        acoustic_features=features,
        species_clues=clues,
    )


def _inspect_mp4_metadata(raw_bytes: bytes) -> dict[str, Any]:
    """Read MP4 ISO-BMFF mvhd timescale/duration and track types without ffmpeg/cv2."""
    info: dict[str, Any] = {"has_audio_track": None, "duration_seconds": None}
    idx_soun = raw_bytes.find(b"soun")
    if idx_soun != -1:
        info["has_audio_track"] = True
    mvhd_idx = raw_bytes.find(b"mvhd")
    if mvhd_idx != -1 and mvhd_idx + 24 <= len(raw_bytes):
        try:
            version = raw_bytes[mvhd_idx + 4]
            if version == 0 and mvhd_idx + 24 <= len(raw_bytes):
                timescale, duration = struct.unpack(">II", raw_bytes[mvhd_idx + 16 : mvhd_idx + 24])
                if timescale > 0:
                    info["duration_seconds"] = round(duration / timescale, 2)
        except Exception:
            pass
    return info


async def process_video_evidence(
    *,
    raw_bytes: bytes,
    filename: str,
    evidence_id: str,
    sampled_frames: list[ImageEvidenceItem],
    extracted_audio: AudioEvidenceItem | None,
    allow_network: bool,
    api_usage: dict[str, Any],
) -> VideoEvidenceItem:
    """Persist video safely and synthesize representative frames + audio track without exhaustive frame scans."""
    ext = Path(filename or "clip.mp4").suffix.lower()
    if ext not in ALLOWED_VIDEO_EXTS:
        raise ValueError(f"Unsupported video format '{ext}'. Allowed: {sorted(ALLOWED_VIDEO_EXTS)}")
    if not raw_bytes or len(raw_bytes) > MAX_VIDEO_BYTES:
        raise ValueError(f"Video '{filename}' is empty or exceeds {MAX_VIDEO_BYTES // (1024 * 1024)} MB limit.")

    vid_dir = UPLOADS_DIR / "videos"
    vid_dir.mkdir(parents=True, exist_ok=True)
    stored_name = _safe_filename(filename, ext)
    dest = vid_dir / stored_name
    dest.write_bytes(raw_bytes)

    meta = _inspect_mp4_metadata(raw_bytes) if ext in {".mp4", ".mov", ".m4v"} else {}
    frame_ids = [f.evidence_id for f in sampled_frames[:MAX_VIDEO_FRAMES]]
    width = sampled_frames[0].width if sampled_frames else None
    height = sampled_frames[0].height if sampled_frames else None

    # Compute inter-frame luminosity / movement activity proxy across representative sampled frames
    motion_score = None
    if len(sampled_frames) >= 2:
        brights = [float(f.visual_characteristics.get("mean_brightness", 128.0)) for f in sampled_frames]
        diffs = [abs(brights[i + 1] - brights[i]) for i in range(len(brights) - 1)]
        motion_score = round(sum(diffs) / max(len(diffs), 1), 2)

    behavior_summary: dict[str, Any] = {
        "sampled_frame_count": len(sampled_frames),
        "inter_frame_brightness_delta": motion_score,
        "activity_inference": (
            "Active movement across sampled intervals"
            if motion_score is not None and motion_score > 6.0
            else "Stationary or subtle posture across sampled intervals"
            if motion_score is not None
            else "No keyframes extracted (metadata/API inspection only)"
        ),
    }

    frame_preds: list[dict[str, Any]] = []
    for f in sampled_frames:
        for d in f.detections:
            frame_preds.append({
                "frame_id": f.evidence_id,
                "label": d.get("predicted_label"),
                "confidence": d.get("confidence", 0.0),
                "is_simulated": d.get("is_simulated", True),
            })

    if allow_network and len(raw_bytes) <= 12 * 1024 * 1024:
        mime = "video/webm" if ext == ".webm" else "video/mp4"
        gem = await analyze_bytes_with_gemini(
            raw_bytes=raw_bytes,
            mime_type=mime,
            prompt_instruction="Analyze representative frames and audio in this wildlife video: identify species, visual characteristics, movement behavior, and vocalizations.",
            api_usage=api_usage,
            timeout_s=20.0,
        )
        if gem and gem.common_name and gem.common_name.lower() != "unknown":
            behavior_summary["gemini_behavior_cues"] = gem.behavior_cues
            frame_preds.insert(0, {
                "frame_id": evidence_id,
                "label": gem.common_name,
                "scientific_name": gem.scientific_name,
                "confidence": float(gem.confidence),
                "is_simulated": False,
                "source": "Gemini Video",
            })

    return VideoEvidenceItem(
        evidence_id=evidence_id,
        filename=filename or stored_name,
        media_url=f"/media/videos/{stored_name}",
        duration_seconds=meta.get("duration_seconds"),
        width=width,
        height=height,
        has_audio_track=meta.get("has_audio_track") or (extracted_audio is not None),
        sampled_frame_ids=frame_ids,
        extracted_audio_id=extracted_audio.evidence_id if extracted_audio else None,
        movement_behavior_summary=behavior_summary,
        frame_species_predictions=frame_preds,
    )


def process_text_evidence(
    *,
    text_description: str,
    voice_transcripts: list[str],
    evidence_id: str,
) -> TextObservationEvidence | None:
    """Structure text & voice transcripts while preserving unverified_user_claim status."""
    combined_parts = [p.strip() for p in [text_description, *voice_transcripts] if p and p.strip()]
    if not combined_parts:
        return None
    joined = " | ".join(combined_parts)
    clues = _heuristically_extract_text_clues(joined)
    return TextObservationEvidence(
        evidence_id=evidence_id,
        raw_text=text_description.strip(),
        voice_transcript=" | ".join([t.strip() for t in voice_transcripts if t.strip()]) or None,
        extracted_clues=clues,
        verification_status="unverified_user_claim",
    )


async def process_location_context(
    *,
    latitude: float | None,
    longitude: float | None,
    manual_location: str | None,
    privacy_mask_gps: bool,
    matched_habitat: dict[str, Any] | None,
    top_species_hint: str | None,
    allow_network: bool,
    api_usage: dict[str, Any],
) -> LocationContext:
    """Resolve optional GPS coordinates, habitat context, GBIF occurrence check, and weather."""
    lat_out = round(latitude, 3) if (latitude is not None and privacy_mask_gps) else latitude
    lon_out = round(longitude, 3) if (longitude is not None and privacy_mask_gps) else longitude

    geo_ctx: dict[str, Any] = {
        "gps_provided": latitude is not None and longitude is not None,
        "manual_location": manual_location,
        "privacy_masked_coordinates": privacy_mask_gps if latitude is not None else False,
    }

    if top_species_hint:
        cat = lookup_catalog_species(top_species_hint)
        if cat:
            geo_ctx["known_distribution_regions"] = cat["regions"]
            geo_ctx["expected_habitats"] = cat["habitats"]

    if allow_network and top_species_hint:
        gbif = await fetch_gbif_species_and_occurrences(
            species_name=top_species_hint,
            latitude=latitude,
            longitude=longitude,
            api_usage=api_usage,
            allow_network=allow_network,
        )
        geo_ctx["gbif_validation"] = gbif

    climate = await fetch_open_meteo_context(
        latitude=latitude,
        longitude=longitude,
        api_usage=api_usage,
        allow_network=allow_network,
    )

    return LocationContext(
        latitude=lat_out,
        longitude=lon_out,
        manual_location=manual_location,
        privacy_masked=bool(privacy_mask_gps and latitude is not None),
        matched_habitat=matched_habitat,
        geographical_context=geo_ctx,
        climate_context=climate,
    )
