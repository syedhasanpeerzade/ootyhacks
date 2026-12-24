"""Visual intelligence service: camera-trap image validation and replaceable detector adapter."""

import logging
from pathlib import Path
from typing import Any, Protocol

logger = logging.getLogger(__name__)

import numpy as np
from PIL import Image, ImageStat

SUPPORTED_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


class ImageDetectorAdapter(Protocol):
    """Replaceable interface for plugging in a real animal detector (e.g., MegaDetector / YOLOv8)."""

    model_name: str
    model_version: str
    is_simulated: bool

    def detect(self, image: Image.Image, filename: str) -> list[dict[str, Any]]:
        ...


class DemoImageDetectorAdapter:
    """Demo fallback animal detector used when no pretrained vision model is loaded.

    IMPORTANT: This is a simulated demo detector, NOT a real wildlife computer vision model.
    """

    model_name = "DemoCameraTrapDetector"
    model_version = "demo-1.0"
    is_simulated = True

    def detect(self, image: Image.Image, filename: str) -> list[dict[str, Any]]:
        width, height = image.size
        stat = ImageStat.Stat(image.convert("RGB"))
        r_mean, g_mean, b_mean = stat.mean
        name_lower = filename.lower()

        if any(k in name_lower for k in ("empty", "blank", "noise", "background")):
            return []

        def box(fx1: float, fy1: float, fx2: float, fy2: float) -> dict[str, int]:
            return {
                "x_min": int(width * fx1),
                "y_min": int(height * fy1),
                "x_max": int(width * fx2),
                "y_max": int(height * fy2),
            }

        if any(k in name_lower for k in ("unknown", "mystery", "unid", "anomaly")):
            return [
                {
                    "predicted_label": "Unidentified Mammal",
                    "signal_class": "uncertain",
                    "confidence": 0.41,
                    "is_unknown_candidate": True,
                    "requires_expert_review": True,
                    "bounding_box": box(0.24, 0.28, 0.72, 0.80),
                    "alternatives": [
                        {"label": "Leopard Cat", "confidence": 0.25},
                        {"label": "Small Indian Civet", "confidence": 0.18},
                    ],
                }
            ]

        if "bird" in name_lower or "peafowl" in name_lower or b_mean > r_mean + 15:
            return [
                {
                    "predicted_label": "Indian Peafowl",
                    "signal_class": "biological",
                    "confidence": 0.88,
                    "is_unknown_candidate": False,
                    "requires_expert_review": False,
                    "bounding_box": box(0.20, 0.18, 0.78, 0.86),
                    "alternatives": [
                        {"label": "Grey Junglefowl", "confidence": 0.07},
                    ],
                }
            ]

        if g_mean >= r_mean and g_mean >= b_mean:
            return [
                {
                    "predicted_label": "Spotted Deer",
                    "signal_class": "biological",
                    "confidence": 0.82,
                    "is_unknown_candidate": False,
                    "requires_expert_review": False,
                    "bounding_box": box(0.18, 0.30, 0.74, 0.84),
                    "alternatives": [
                        {"label": "Sambar Deer", "confidence": 0.11},
                    ],
                }
            ]

        return [
            {
                "predicted_label": "Unidentified Mammal",
                "signal_class": "uncertain",
                "confidence": 0.49,
                "is_unknown_candidate": True,
                "requires_expert_review": True,
                "bounding_box": box(0.28, 0.26, 0.68, 0.76),
                "alternatives": [
                    {"label": "Asian Palm Civet", "confidence": 0.23},
                    {"label": "Spotted Deer", "confidence": 0.14},
                ],
            }
        ]


def validate_image_extension(filename: str) -> None:
    """Validate that an uploaded image filename has a supported extension."""
    ext = Path(filename).suffix.lower()
    if ext not in SUPPORTED_IMAGE_EXTENSIONS:
        raise ValueError(
            f"Unsupported image format '{ext}'. Supported formats: {', '.join(sorted(SUPPORTED_IMAGE_EXTENSIONS))}."
        )


def _extract_image_embedding(image: Image.Image) -> list[float]:
    """Compute a compact normalized RGB color-histogram embedding (8 dims) for clustering demos."""
    rgb = image.convert("RGB").resize((64, 64))
    arr = np.asarray(rgb, dtype=np.float32) / 255.0
    means = arr.mean(axis=(0, 1))
    stds = arr.std(axis=(0, 1))
    gray = arr.mean(axis=2)
    bright_ratio = float((gray > 0.6).mean())
    dark_ratio = float((gray < 0.25).mean())
    vec = np.array(
        [means[0], means[1], means[2], stds[0], stds[1], stds[2], bright_ratio, dark_ratio],
        dtype=np.float32,
    )
    norm = float(np.linalg.norm(vec))
    normed = (vec / norm) if norm > 1e-8 else vec
    return [round(float(x), 5) for x in normed.tolist()]


def analyze_image_file(
    file_path: Path,
    original_filename: str,
    adapter: ImageDetectorAdapter | None = None,
    *,
    latitude: float | None = None,
    longitude: float | None = None,
    habitat: str | None = None,
) -> dict[str, Any]:
    """Validate an image, extract metadata/embedding, and run detection via the configured adapter."""
    if adapter is None:
        try:
            from services.aiml_integration import analyze_image, is_external_pipeline_available

            if is_external_pipeline_available():
                with Image.open(file_path) as img:
                    img.load()
                    width, height, mode = img.size[0], img.size[1], img.mode
                integrated = analyze_image(
                    file_path, file_path.stem, latitude=latitude, longitude=longitude, habitat=habitat
                )
                return {
                    "width": width,
                    "height": height,
                    "mode": mode,
                    "embedding": integrated["embedding"],
                    "detections": integrated["detections"],
                    "model_name": integrated["model_name"],
                    "model_version": integrated["model_version"],
                    "is_simulated": integrated["is_simulated"],
                    "model_available": integrated["model_available"],
                    "aiml_result": integrated["aiml_result"],
                }
        except (FileNotFoundError, ModuleNotFoundError, RuntimeError) as exc:
            logger.warning("External AIML image pipeline unavailable (%s); trying Gemini/local adapter.", exc)

        # Prefer real Gemini Vision adapter when GEMINI_API_KEY is configured in backend/.env
        from services.gemini_adapter import GeminiImageDetectorAdapter, get_gemini_config

        gemini_key, gemini_model = get_gemini_config()
        if gemini_key:
            try:
                gem_adapter = GeminiImageDetectorAdapter(gemini_key, gemini_model)
                with Image.open(file_path) as img:
                    img.load()
                    width, height = img.size
                    mode = img.mode
                    embedding = _extract_image_embedding(img)
                    raw_detections = gem_adapter.detect(img, original_filename)
                return {
                    "width": width,
                    "height": height,
                    "mode": mode,
                    "embedding": embedding,
                    "detections": raw_detections,
                    "model_name": gem_adapter.model_name,
                    "model_version": gem_adapter.model_version,
                    "is_simulated": False,
                }
            except Exception as exc:
                logger.warning("Gemini Vision call failed (%s); falling back to DemoImageDetectorAdapter.", exc)

    active_adapter = adapter or DemoImageDetectorAdapter()
    with Image.open(file_path) as img:
        img.load()
        width, height = img.size
        mode = img.mode
        embedding = _extract_image_embedding(img)
        raw_detections = active_adapter.detect(img, original_filename)

    return {
        "width": width,
        "height": height,
        "mode": mode,
        "embedding": embedding,
        "detections": raw_detections,
        "model_name": active_adapter.model_name,
        "model_version": active_adapter.model_version,
        "is_simulated": active_adapter.is_simulated,
    }
