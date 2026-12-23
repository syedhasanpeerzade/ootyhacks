"""Image validation, preprocessing, and quality assessment.

Uses already-installed Pillow, NumPy, and SciPy (no OpenCV required).
Checks:
  - File existence, non-empty size, format (JPG/JPEG/PNG/WEBP), and corruption.
  - EXIF orientation fix and RGB conversion.
  - Blur score via variance of Laplacian (scipy.ndimage.laplace).
  - Brightness (low lighting / overexposure) and contrast (std dev).
  - Resolution / tiny-subject warning.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError
from scipy.ndimage import laplace

SUPPORTED_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
MAX_IMAGE_SIZE_BYTES = 25 * 1024 * 1024  # 25 MB safety cap
MIN_RECOMMENDED_SIDE_PX = 224


class ImageValidationError(ValueError):
    """Raised when an uploaded image is missing, empty, unsupported, or corrupted."""


@dataclass
class ImageQualityReport:
    """Transparent image quality metrics (not a learned organism detector)."""

    file_name: str
    format: str | None
    width: int
    height: int
    channels: int
    file_size_bytes: int
    blur_score: float         # Variance of Laplacian (lower = blurrier)
    mean_brightness: float    # [0, 255] grayscale mean
    contrast_std: float       # [0, 128] grayscale std dev
    quality_status: str       # "acceptable" | "poor" | "unusable"
    warnings: list[str]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class PreprocessedImage:
    """Container holding the validated PIL image, resized copy, and quality metrics."""

    image: Image.Image
    original_path: str
    quality: ImageQualityReport


def load_and_preprocess_image(
    file_path: str | Path,
    target_size: tuple[int, int] | None = (512, 512),
) -> PreprocessedImage:
    """Validate, EXIF-orient, convert to RGB, assess quality, and optionally resize."""
    path = Path(file_path)

    if not path.exists():
        raise ImageValidationError(f"Image file not found: {path}")
    if not path.is_file():
        raise ImageValidationError(f"Path is not a file: {path}")

    file_size = path.stat().st_size
    if file_size == 0:
        raise ImageValidationError(f"Image file is empty (0 bytes): {path.name}")
    if file_size > MAX_IMAGE_SIZE_BYTES:
        raise ImageValidationError(
            f"Image exceeds {MAX_IMAGE_SIZE_BYTES // (1024 * 1024)} MB limit: "
            f"{file_size / (1024 * 1024):.1f} MB"
        )

    ext = path.suffix.lower()
    if ext not in SUPPORTED_IMAGE_EXTENSIONS:
        supported = ", ".join(sorted(SUPPORTED_IMAGE_EXTENSIONS))
        raise ImageValidationError(
            f"Unsupported image format '{ext or '(no extension)'}'. Supported: {supported}"
        )

    try:
        with Image.open(path) as raw_img:
            img_format = raw_img.format
            raw_img.load()  # Force decoding so truncated/corrupted payloads fail immediately.
            oriented = ImageOps.exif_transpose(raw_img)
            rgb = oriented.convert("RGB")
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as exc:
        raise ImageValidationError(
            f"Corrupted or unreadable image file '{path.name}': {exc}"
        ) from exc

    width, height = rgb.size
    if width <= 0 or height <= 0:
        raise ImageValidationError(f"Invalid image dimensions in '{path.name}': {width}x{height}")

    # Compute transparent quality metrics on grayscale image (capped at 512px for consistent blur scale).
    probe = rgb.copy()
    probe.thumbnail((512, 512))
    gray = np.asarray(probe.convert("L"), dtype=np.float32)

    blur_score = float(np.var(laplace(gray)))
    mean_brightness = float(np.mean(gray))
    contrast_std = float(np.std(gray))

    warnings: list[str] = []
    quality_status = "acceptable"

    if contrast_std < 3.0:
        quality_status = "unusable"
        warnings.append("Image appears blank or nearly uniform (very low contrast).")
    else:
        if min(width, height) < MIN_RECOMMENDED_SIDE_PX:
            quality_status = "poor"
            warnings.append(
                f"Low resolution ({width}x{height}px < {MIN_RECOMMENDED_SIDE_PX}px); small organisms may be missed."
            )
        if blur_score < 25.0:
            quality_status = "poor"
            warnings.append(
                f"Image may be blurred or out of focus (Laplacian variance={blur_score:.1f})."
            )
        if mean_brightness < 35.0:
            quality_status = "poor"
            warnings.append(
                f"Low lighting / underexposed image (mean brightness={mean_brightness:.1f}/255)."
            )
        elif mean_brightness > 235.0:
            quality_status = "poor"
            warnings.append(
                f"Overexposed / washed-out image (mean brightness={mean_brightness:.1f}/255)."
            )

    out_image = rgb.copy()
    if target_size is not None:
        out_image.thumbnail(target_size, Image.Resampling.LANCZOS)

    report = ImageQualityReport(
        file_name=path.name,
        format=img_format,
        width=width,
        height=height,
        channels=3,
        file_size_bytes=file_size,
        blur_score=round(blur_score, 2),
        mean_brightness=round(mean_brightness, 2),
        contrast_std=round(contrast_std, 2),
        quality_status=quality_status,
        warnings=warnings,
    )

    return PreprocessedImage(
        image=out_image,
        original_path=str(path.resolve()),
        quality=report,
    )
