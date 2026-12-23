"""Real pretrained BirdNET species recognition & embedding extraction.

Stage 3 module for Beyond the Canopy.
Built against the verified installed API of `birdnet` (v1.7.0):
  - `birdnet.load("acoustic", version, backend, precision=..., library=...)`
  - `model.predict(file_path, ...)` -> `AcousticFilePredictionResult`
  - `model.encode(file_path, ...)`  -> `AcousticFileEncodingResult`

Default model: BirdNET v2.4 (`tf` + `library="litert"`, `precision="fp16"`):
  - CPU-compatible with NO TensorFlow dependency (uses `ai-edge-litert`).
  - ~53 MB download (faster for hackathon setup than V3.0 ONNX at ~174 MB).
  - 48 kHz sample rate, 6,522 species, 1,024-dim learned audio embeddings.

Override via environment variables:
  - BTC_BIRDNET_VERSION=3.0
  - BTC_BIRDNET_BACKEND=onnx
  - BTC_BIRDNET_PRECISION=fp16
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import numpy as np

# Keep downloaded BirdNET model weights inside project `models/` folder (gitignored).
PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_MODEL_CACHE = PROJECT_ROOT / "models" / "birdnet_cache"

DEFAULT_VERSION = os.getenv("BTC_BIRDNET_VERSION", "2.4")
DEFAULT_BACKEND = os.getenv("BTC_BIRDNET_BACKEND", "tf")
DEFAULT_PRECISION = os.getenv("BTC_BIRDNET_PRECISION", "fp16")


class BirdNETInferenceError(RuntimeError):
    """Raised when BirdNET fails to load or run inference on an audio file."""


def _parse_birdnet_label(raw_label: str) -> tuple[str | None, str]:
    """Split official BirdNET label 'Scientific name_Common name'.

    Returns (scientific_name, common_name). If no underscore is present,
    returns (None, raw_label).
    """
    label = str(raw_label).strip()
    if "_" in label:
        sci, common = label.split("_", 1)
        return sci.strip() or None, common.strip() or label
    return None, label


class BirdNETDetector:
    """Lazy-loading wrapper around official `birdnet` v1.7.0 acoustic models."""

    def __init__(
        self,
        version: str = DEFAULT_VERSION,
        backend: str = DEFAULT_BACKEND,
        precision: str = DEFAULT_PRECISION,
        lang: str = "en_us",
        cache_dir: str | Path = DEFAULT_MODEL_CACHE,
    ) -> None:
        self.version = version
        self.backend = backend
        self.precision = precision
        self.lang = lang
        self.cache_dir = Path(cache_dir)
        self._model: Any | None = None

    @property
    def target_sample_rate(self) -> int:
        """Return the sample rate expected by the configured BirdNET model."""
        if self._model is not None:
            return int(self._model.get_sample_rate())
        return 32000 if self.version == "3.0" else 48000

    @property
    def is_loaded(self) -> bool:
        return self._model is not None

    def load_model(self) -> Any:
        """Load (and download on first use) the configured BirdNET model."""
        if self._model is not None:
            return self._model

        try:
            self.cache_dir.mkdir(parents=True, exist_ok=True)
            # birdnet reads BIRDNET_APP_DATA to determine where model weights are cached.
            os.environ.setdefault("BIRDNET_APP_DATA", str(self.cache_dir.resolve()))

            import birdnet

            kwargs: dict[str, Any] = {
                "precision": self.precision,
                "lang": self.lang,
            }
            # For backend="tf", use LiteRT interpreter so TensorFlow is NOT required.
            if self.backend == "tf":
                kwargs["library"] = "litert"

            self._model = birdnet.load(
                "acoustic",
                self.version,
                self.backend,
                **kwargs,
            )
            return self._model
        except Exception as exc:
            raise BirdNETInferenceError(
                f"Failed to load BirdNET model (v{self.version}, {self.backend}, {self.precision}): {exc}"
            ) from exc

    def predict(
        self,
        file_path: str | Path,
        top_k: int = 5,
        confidence_threshold: float = 0.05,
        overlap_duration_s: float = 0.0,
        bandpass_fmin: int = 0,
        bandpass_fmax: int = 15000,
    ) -> list[dict[str, Any]]:
        """Run real BirdNET species prediction on a validated audio file.

        Returns detections sorted by descending confidence:
          [{"species": ..., "common_name": ..., "scientific_name": ...,
            "confidence": float, "start_time": float, "end_time": float}]
        """
        model = self.load_model()
        path = Path(file_path).resolve()

        try:
            result = model.predict(
                path,
                top_k=top_k,
                overlap_duration_s=overlap_duration_s,
                bandpass_fmin=bandpass_fmin,
                bandpass_fmax=bandpass_fmax,
                default_confidence_threshold=confidence_threshold,
                device="CPU",
            )
        except Exception as exc:
            raise BirdNETInferenceError(
                f"BirdNET prediction failed for '{path.name}': {exc}"
            ) from exc

        if len(result.unprocessable_inputs) > 0:
            raise BirdNETInferenceError(
                f"BirdNET could not process audio file '{path.name}'."
            )

        df = result.to_dataframe()
        if df.empty:
            return []

        detections: list[dict[str, Any]] = []
        for row in df.to_dict(orient="records"):
            raw_name = str(row.get("species_name", ""))
            sci_name, common_name = _parse_birdnet_label(raw_name)
            detections.append(
                {
                    "species": raw_name,
                    "common_name": common_name,
                    "scientific_name": sci_name,
                    "confidence": round(float(row["confidence"]), 4),
                    "start_time": round(float(row["start_time"]), 2),
                    "end_time": round(float(row["end_time"]), 2),
                }
            )

        detections.sort(key=lambda d: d["confidence"], reverse=True)
        return detections

    def encode(
        self,
        file_path: str | Path,
        overlap_duration_s: float = 0.0,
        bandpass_fmin: int = 0,
        bandpass_fmax: int = 15000,
    ) -> dict[str, Any]:
        """Extract real learned BirdNET audio embeddings for similarity/clustering.

        Returns a dict with:
          - "mean_embedding": 1D float32 numpy array (or None if no valid segments)
          - "segment_embeddings": 2D float32 numpy array (shape [n_segments, emb_dim])
          - "embedding_dim": int
        """
        model = self.load_model()
        path = Path(file_path).resolve()

        try:
            enc_result = model.encode(
                path,
                overlap_duration_s=overlap_duration_s,
                bandpass_fmin=bandpass_fmin,
                bandpass_fmax=bandpass_fmax,
                device="CPU",
            )
        except Exception as exc:
            raise BirdNETInferenceError(
                f"BirdNET embedding extraction failed for '{path.name}': {exc}"
            ) from exc

        emb_array = np.asarray(enc_result.embeddings)
        masked = np.asarray(enc_result.embeddings_masked, dtype=bool)
        # In birdnet 1.7.0, both embeddings and embeddings_masked have shape
        # (n_inputs, max_n_segments, emb_dim). Collapse the embedding axis so we
        # keep intact 2D segment vectors of shape (n_valid_segments, emb_dim).
        if emb_array.ndim == 3:
            if masked.ndim == 3:
                seg_valid = ~np.all(masked[0], axis=-1)
            elif masked.ndim == 2:
                seg_valid = ~masked[0]
            else:
                seg_valid = np.ones(emb_array.shape[1], dtype=bool)
            valid_segs = emb_array[0][seg_valid]
        elif emb_array.ndim == 2:
            if masked.ndim == 2:
                seg_valid = ~np.all(masked, axis=-1)
            elif masked.ndim == 1:
                seg_valid = ~masked
            else:
                seg_valid = np.ones(emb_array.shape[0], dtype=bool)
            valid_segs = emb_array[seg_valid]
        else:
            valid_segs = np.empty((0, int(enc_result.emb_dim)), dtype=np.float32)

        valid_segs = np.asarray(valid_segs, dtype=np.float32)
        if valid_segs.size == 0 or not np.isfinite(valid_segs).all():
            return {
                "mean_embedding": None,
                "segment_embeddings": np.empty((0, int(enc_result.emb_dim)), dtype=np.float32),
                "embedding_dim": int(enc_result.emb_dim),
            }

        mean_emb = np.mean(valid_segs, axis=0).astype(np.float32)
        return {
            "mean_embedding": mean_emb,
            "segment_embeddings": valid_segs,
            "embedding_dim": int(enc_result.emb_dim),
        }


# Process-wide reusable instance so FastAPI does not reload the model on every request.
_DEFAULT_DETECTOR: BirdNETDetector | None = None


def get_detector() -> BirdNETDetector:
    global _DEFAULT_DETECTOR
    if _DEFAULT_DETECTOR is None:
        _DEFAULT_DETECTOR = BirdNETDetector()
    return _DEFAULT_DETECTOR
