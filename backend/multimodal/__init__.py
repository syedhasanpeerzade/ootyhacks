"""Multimodal 12-Agent Wildlife Intelligence Engine (additive extension to Canopy AI)."""

from pathlib import Path

MULTIMODAL_DIR = Path(__file__).resolve().parent
BACKEND_DIR = MULTIMODAL_DIR.parent
UPLOADS_DIR = BACKEND_DIR / "uploads"
REPORTS_DIR = UPLOADS_DIR / "multimodal_reports"

ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}
ALLOWED_AUDIO_EXTS = {".wav", ".mp3", ".ogg", ".flac", ".m4a", ".webm"}
ALLOWED_VIDEO_EXTS = {".mp4", ".webm", ".mov", ".m4v"}

MAX_IMAGE_BYTES = 15 * 1024 * 1024
MAX_AUDIO_BYTES = 20 * 1024 * 1024
MAX_VIDEO_BYTES = 50 * 1024 * 1024
MAX_VIDEO_FRAMES = 6
