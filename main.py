"""CLI and orchestration entry point for Beyond the Canopy AI/ML audio engine.

Runs the full end-to-end pipeline:
  1. Audio validation, metadata inspection, mono conversion, resampling (Stage 2)
  2. Log-Mel spectrogram PNG generation (Stage 4)
  3. Signal quality and coarse activity assessment (Stage 5)
  4. Real BirdNET species prediction (and optional embeddings) (Stage 3)
  5. Uncertainty-aware unknown candidate detection & explanation (Stage 5)
  6. Exact 14-key JSON contract output saved to `outputs/predictions/`

Usage:
  python main.py --file data/audio/sample.wav --id WG-AUD-001
"""

from __future__ import annotations

import argparse
import json
import uuid
from pathlib import Path
from typing import Any

import numpy as np

from audio_engine.clustering import EmbeddingClusterer
from audio_engine.explanation import assemble_observation_json
from audio_engine.novelty_detection import evaluate_observation
from audio_engine.preprocessing import (
    generate_spectrogram,
    load_and_preprocess_audio,
)
from audio_engine.signal_analysis import assess_signal
from audio_engine.species_detection import (
    BirdNETDetector,
    BirdNETInferenceError,
    get_detector,
)
from ecology_engine.ecological_context import assess_ecological_context
from intelligence_engine.explanation import build_image_explanation
from intelligence_engine.multimodal_fusion import fuse_modalities
from intelligence_engine.novelty_detection import classify_open_set_observation
from vision_engine.image_preprocessing import load_and_preprocess_image
from vision_engine.organism_detection import BioCLIPOrganismDetector, get_vision_detector

PROJECT_ROOT = Path(__file__).resolve().parent
PREDICTIONS_DIR = PROJECT_ROOT / "outputs" / "predictions"
SPECTROGRAMS_DIR = PROJECT_ROOT / "outputs" / "spectrograms"


def analyze_audio_file(
    audio_path: str | Path,
    observation_id: str | None = None,
    detector: BirdNETDetector | None = None,
    clusterer: EmbeddingClusterer | None = None,
    extract_embeddings: bool = False,
    save_json: bool = True,
    strict_model: bool = False,
    save_embeddings_path: str | Path | None = None,
) -> dict[str, Any]:
    """Run the full audio biodiversity pipeline and return the JSON contract dict.

    If `strict_model=False` and BirdNET fails (e.g., offline without cached weights),
    the pipeline stays HONEST: it marks `model_available=False`, returns empty
    `detections=[]`, `predicted_species=null`, `confidence=null`, `review_status="needs_review"`,
    and explains why. It NEVER fabricates species predictions.
    """
    obs_id = observation_id or f"WG-AUD-{uuid.uuid4().hex[:6].upper()}"
    active_detector = detector or get_detector()

    # Stage 2: Load, validate, convert to mono at model's expected sample rate.
    # For very short/silent files we still want preprocessing + spectrogram + quality check.
    preprocessed = load_and_preprocess_audio(
        audio_path,
        target_sample_rate=active_detector.target_sample_rate,
        save_processed_wav=True,
    )

    # Stage 4: Always generate spectrogram for visual evidence.
    spec_out = SPECTROGRAMS_DIR / f"{obs_id}.png"
    spectrogram_path = generate_spectrogram(
        waveform=preprocessed.waveform,
        sample_rate=preprocessed.sample_rate,
        output_path=spec_out,
        title=f"{obs_id} — {preprocessed.original_metadata.file_name}",
    )

    # Stage 5a: Transparent DSP signal quality & coarse activity assessment.
    signal = assess_signal(preprocessed.waveform, preprocessed.sample_rate)

    # Stage 3: Real BirdNET inference (skip only if completely silent/unusable).
    detections: list[dict[str, Any]] = []
    model_available = True
    embedding_novelty_score: float | None = None

    # Use processed standardized WAV path so BirdNET reads clean mono audio.
    model_input_path = preprocessed.processed_wav_path or preprocessed.original_metadata.file_path

    if signal.quality_status != "unusable":
        try:
            detections = active_detector.predict(
                model_input_path,
                top_k=5,
                confidence_threshold=0.05,
            )

            if extract_embeddings or (clusterer is not None and clusterer.has_reference_index):
                enc = active_detector.encode(model_input_path)
                mean_emb = enc.get("mean_embedding")
                if mean_emb is not None:
                    if clusterer is not None and clusterer.has_reference_index:
                        embedding_novelty_score = clusterer.compute_novelty_score(mean_emb)
                    if save_embeddings_path is not None:
                        emb_path = Path(save_embeddings_path)
                        emb_path.parent.mkdir(parents=True, exist_ok=True)
                        np.save(str(emb_path), mean_emb)
        except BirdNETInferenceError:
            if strict_model:
                raise
            model_available = False
            detections = []
            embedding_novelty_score = None

    top_detection = detections[0] if detections else None

    # Stage 5b/c: Uncertainty-aware routing & exact JSON contract.
    decision = evaluate_observation(
        signal=signal,
        top_detection=top_detection,
        embedding_novelty_score=embedding_novelty_score,
        model_available=model_available,
    )

    result = assemble_observation_json(
        observation_id=obs_id,
        decision=decision,
        signal=signal,
        top_detection=top_detection,
        detections=detections,
        spectrogram_path=spectrogram_path,
    )

    # Remove temporary processed WAV created beside uploaded/source file to stay clean.
    if preprocessed.processed_wav_path:
        try:
            tmp_wav = Path(preprocessed.processed_wav_path)
            if tmp_wav.exists() and tmp_wav != Path(preprocessed.original_metadata.file_path):
                tmp_wav.unlink()
        except OSError:
            pass

    if save_json:
        PREDICTIONS_DIR.mkdir(parents=True, exist_ok=True)
        out_json = PREDICTIONS_DIR / f"{obs_id}.json"
        out_json.write_text(json.dumps(result, indent=2), encoding="utf-8")

    return result


def analyze_image_file(
    image_path: str | Path,
    observation_id: str | None = None,
    vision_detector: BioCLIPOrganismDetector | None = None,
    latitude: float | None = None,
    longitude: float | None = None,
    habitat: str | None = None,
    candidate_labels: list[tuple[str, str]] | None = None,
    embedding_distance: float | None = None,
    allow_network_ecology: bool = True,
    save_json: bool = True,
) -> dict[str, Any]:
    """Analyze an organism image (animal, plant, or fungi) with quality & ecology checks."""
    obs_id = observation_id or f"WG-IMG-{uuid.uuid4().hex[:6].upper()}"
    active_vision = vision_detector or get_vision_detector()

    preprocessed = load_and_preprocess_image(image_path)
    quality_dict = preprocessed.quality.to_dict()

    if preprocessed.quality.quality_status == "unusable":
        vision_res: dict[str, Any] = {
            "model_available": False,
            "organism_group": None,
            "predicted_species": None,
            "scientific_name": None,
            "confidence": None,
            "predictions": [],
            "bounding_boxes": [],
            "note": "Image quality unusable; organism recognition skipped.",
        }
    else:
        vision_res = active_vision.predict(
            preprocessed.image,
            candidate_labels=candidate_labels,
        )

    decision = classify_open_set_observation(
        confidence=vision_res.get("confidence"),
        quality_status=preprocessed.quality.quality_status,
        likely_biological=(
            False
            if vision_res.get("organism_group") == "non_biological"
            else (True if vision_res.get("organism_group") else None)
        ),
        embedding_distance=embedding_distance,
        model_available=bool(vision_res.get("model_available")),
    )

    eco = assess_ecological_context(
        scientific_name=vision_res.get("scientific_name"),
        latitude=latitude,
        longitude=longitude,
        habitat=habitat,
        allow_network=allow_network_ecology,
    )

    explanation = build_image_explanation(
        quality=quality_dict,
        vision_result=vision_res,
        decision=decision,
        eco_context=eco,
    )

    result: dict[str, Any] = {
        "observation_id": obs_id,
        "modality": "image",
        "organism_group": vision_res.get("organism_group") or eco.get("organism_group"),
        "predicted_species": vision_res.get("predicted_species"),
        "scientific_name": vision_res.get("scientific_name"),
        "confidence": vision_res.get("confidence"),
        "unknown_candidate": decision["unknown_candidate"],
        "novelty_score": decision["novelty_score"],
        "quality_status": preprocessed.quality.quality_status,
        "quality_details": quality_dict,
        "bounding_boxes": vision_res.get("bounding_boxes", []),
        "predictions": vision_res.get("predictions", []),
        "ecological_context": eco,
        "evidence": [
            {
                "modality": "image",
                "model_available": vision_res.get("model_available"),
                "predictions": vision_res.get("predictions", []),
            }
        ],
        "explanation": explanation,
        "review_status": decision["review_status"],
    }

    if save_json:
        PREDICTIONS_DIR.mkdir(parents=True, exist_ok=True)
        (PREDICTIONS_DIR / f"{obs_id}.json").write_text(
            json.dumps(result, indent=2), encoding="utf-8"
        )

    return result


def analyze_biodiversity_observation(
    *,
    audio_path: str | Path | None = None,
    image_path: str | Path | None = None,
    observation_id: str | None = None,
    latitude: float | None = None,
    longitude: float | None = None,
    habitat: str | None = None,
    allow_network_ecology: bool = True,
    save_json: bool = True,
) -> dict[str, Any]:
    """Run available modalities (audio, image, ecology) and combine with late fusion."""
    if audio_path is None and image_path is None:
        raise ValueError("Provide at least one of audio_path or image_path.")

    obs_id = observation_id or f"WG-MM-{uuid.uuid4().hex[:6].upper()}"

    audio_res: dict[str, Any] | None = None
    image_res: dict[str, Any] | None = None

    if audio_path is not None:
        audio_res = analyze_audio_file(
            audio_path=audio_path,
            observation_id=f"{obs_id}-AUD",
            save_json=False,
            strict_model=False,
        )

    if image_path is not None:
        image_res = analyze_image_file(
            image_path=image_path,
            observation_id=f"{obs_id}-IMG",
            latitude=latitude,
            longitude=longitude,
            habitat=habitat,
            allow_network_ecology=allow_network_ecology,
            save_json=False,
        )

    # Pick scientific name for top-level ecological check (prefer agreement or single available).
    sci_name = (
        (audio_res or {}).get("scientific_name")
        or (image_res or {}).get("scientific_name")
    )
    eco = assess_ecological_context(
        scientific_name=sci_name,
        latitude=latitude,
        longitude=longitude,
        habitat=habitat,
        allow_network=allow_network_ecology,
    )

    fused = fuse_modalities(
        observation_id=obs_id,
        audio_result=audio_res,
        image_result=image_res,
        ecological_context=eco,
    )

    if save_json:
        PREDICTIONS_DIR.mkdir(parents=True, exist_ok=True)
        (PREDICTIONS_DIR / f"{obs_id}.json").write_text(
            json.dumps(fused, indent=2), encoding="utf-8"
        )

    return fused


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Beyond the Canopy — Multimodal Wildlife Biodiversity Analyzer"
    )
    parser.add_argument("--file", default=None, help="Path to input audio file")
    parser.add_argument("--image", default=None, help="Path to input organism image")
    parser.add_argument("--lat", type=float, default=None, help="Optional latitude")
    parser.add_argument("--lon", type=float, default=None, help="Optional longitude")
    parser.add_argument("--habitat", default=None, help="Optional habitat label")
    parser.add_argument("--id", default=None, help="Observation ID (e.g., WG-OBS-001)")
    parser.add_argument(
        "--embeddings",
        action="store_true",
        help="Also extract BirdNET learned embeddings (audio mode)",
    )
    parser.add_argument(
        "--strict-model",
        action="store_true",
        help="Fail instead of returning ambiguous status if BirdNET cannot run",
    )
    parser.add_argument(
        "--offline-ecology",
        action="store_true",
        help="Use only local Western Ghats taxonomy cache (no GBIF network calls)",
    )
    args = parser.parse_args()

    if not args.file and not args.image:
        parser.error("Provide --file (audio), --image (image), or both.")

    if args.file and args.image:
        output = analyze_biodiversity_observation(
            audio_path=args.file,
            image_path=args.image,
            observation_id=args.id,
            latitude=args.lat,
            longitude=args.lon,
            habitat=args.habitat,
            allow_network_ecology=not args.offline_ecology,
        )
    elif args.image:
        output = analyze_image_file(
            image_path=args.image,
            observation_id=args.id,
            latitude=args.lat,
            longitude=args.lon,
            habitat=args.habitat,
            allow_network_ecology=not args.offline_ecology,
        )
    else:
        output = analyze_audio_file(
            audio_path=args.file,
            observation_id=args.id,
            extract_embeddings=args.embeddings,
            strict_model=args.strict_model,
        )

    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
