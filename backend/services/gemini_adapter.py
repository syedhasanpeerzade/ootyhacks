"""Gemini Vision & Bioacoustic REST adapters used when GEMINI_API_KEY is configured."""

from __future__ import annotations

import base64
import io
import json
import logging
import os
import re
from pathlib import Path
from typing import Any

import httpx
from dotenv import load_dotenv
from PIL import Image

logger = logging.getLogger(__name__)

_BACKEND_ENV = Path(__file__).resolve().parents[1] / ".env"


DEFAULT_GEMINI_MODELS = ("gemini-3.5-flash-lite", "gemini-flash-latest", "gemini-3.5-flash")


def _model_candidates(primary_model: str) -> list[str]:
    candidates = [primary_model.strip(), *DEFAULT_GEMINI_MODELS]
    out: list[str] = []
    for m in candidates:
        if m and m not in out:
            out.append(m)
    return out


def _extract_candidate_text(data: dict[str, Any]) -> str:
    parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
    texts = [p.get("text", "") for p in parts if isinstance(p, dict) and p.get("text")]
    return "\n".join(texts).strip()


def get_gemini_config() -> tuple[str | None, str]:
    """Return (api_key_or_none, model_name) from environment / backend/.env without logging secrets."""
    key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not key and _BACKEND_ENV.is_file():
        # Reload .env if GEMINI_API_KEY was empty when server first booted
        load_dotenv(_BACKEND_ENV, override=True)
        key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not key or key.lower().startswith("your_") or "here" in key.lower():
        key = None
    model = (os.getenv("GEMINI_MODEL") or "gemini-3.5-flash-lite").strip()
    return key, model


def _parse_json_object(raw_text: str) -> dict[str, Any] | None:
    text = raw_text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.IGNORECASE | re.DOTALL).strip()
    try:
        parsed = json.loads(text)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        match = re.search(r"\{.*\}", text, flags=re.DOTALL)
        if not match:
            return None
        try:
            parsed = json.loads(match.group(0))
            return parsed if isinstance(parsed, dict) else None
        except Exception:
            return None


def _box_1000_to_pixels(box_2d: Any, width: int, height: int) -> dict[str, int] | None:
    if not isinstance(box_2d, (list, tuple)) or len(box_2d) != 4:
        return None
    try:
        ymin, xmin, ymax, xmax = [float(v) for v in box_2d]
    except (TypeError, ValueError):
        return None
    # Clamp coordinates cleanly to image dimensions
    x1 = max(0, min(width - 1, int(round((xmin / 1000.0) * width))))
    y1 = max(0, min(height - 1, int(round((ymin / 1000.0) * height))))
    x2 = max(x1 + 1, min(width, int(round((xmax / 1000.0) * width))))
    y2 = max(y1 + 1, min(height, int(round((ymax / 1000.0) * height))))
    return {"x_min": x1, "y_min": y1, "x_max": x2, "y_max": y2}


class GeminiImageDetectorAdapter:
    """Real vision detection adapter powered by Google Gemini REST API."""

    is_simulated = False

    def __init__(self, api_key: str, model: str = "gemini-2.5-flash") -> None:
        self._api_key = api_key
        self.model_version = model
        self.model_name = f"Gemini Vision ({model})"

    def detect(self, image: Image.Image, filename: str) -> list[dict[str, Any]]:
        width, height = image.size
        buf = io.BytesIO()
        image.convert("RGB").save(buf, format="JPEG", quality=90)
        img_bytes = buf.getvalue()

        prompt = (
            "You are a wildlife camera-trap species identification model. "
            "Detect all visible wild animals in this image. If there are no animals, return {\"detections\": []}. "
            "Otherwise return strict JSON only: "
            "{\"detections\": [{\"predicted_label\": \"Common Species Name (e.g. Bengal Tiger)\", "
            "\"scientific_name\": \"Scientific name or null\", "
            "\"signal_class\": \"biological\" | \"uncertain\", "
            "\"confidence\": 0.0_to_1.0, "
            "\"box_2d\": [ymin, xmin, ymax, xmax] (integers normalized 0..1000), "
            "\"alternatives\": [{\"label\": \"Similar Species\", \"confidence\": 0.0_to_1.0}]}]}. "
            f"Filename context (do not trust blindly over visual pixels): {filename}."
        )

        payload = {
            "contents": [
                {
                    "parts": [
                        {"text": prompt},
                        {
                            "inlineData": {
                                "mimeType": "image/jpeg",
                                "data": base64.b64encode(img_bytes).decode("ascii"),
                            }
                        },
                    ]
                }
            ],
            "generationConfig": {"temperature": 0.1, "responseMimeType": "application/json"},
        }

        data: dict[str, Any] | None = None
        used_model = self.model_version
        with httpx.Client(timeout=20.0) as client:
            for candidate_model in _model_candidates(self.model_version):
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{candidate_model}:generateContent"
                resp = client.post(url, params={"key": self._api_key}, json=payload)
                if resp.status_code == 200:
                    data = resp.json()
                    used_model = candidate_model
                    break
                if resp.status_code in (404, 429, 503):
                    continue
                raise RuntimeError(f"Gemini Vision API returned HTTP {resp.status_code}")

        if data is None:
            raise RuntimeError("No Gemini Vision model candidate succeeded (404/503).")
        self.model_version = used_model
        self.model_name = f"Gemini Vision ({used_model})"

        raw_text = _extract_candidate_text(data)
        parsed = _parse_json_object(raw_text)
        if not parsed or not isinstance(parsed.get("detections"), list):
            raise ValueError("Gemini Vision API returned non-conforming JSON schema.")

        results: list[dict[str, Any]] = []
        for item in parsed["detections"]:
            if not isinstance(item, dict):
                continue
            label = str(item.get("predicted_label") or "Unidentified Wildlife").strip()
            conf = max(0.0, min(1.0, float(item.get("confidence") or 0.0)))
            sig = str(item.get("signal_class") or "biological").strip().lower()
            if sig not in {"biological", "uncertain", "environmental_noise"}:
                sig = "uncertain"
            is_unknown = conf < 0.60 or "unidentified" in label.lower() or sig == "uncertain"
            bbox = _box_1000_to_pixels(item.get("box_2d"), width, height)
            alts = []
            for alt in item.get("alternatives") or []:
                if isinstance(alt, dict) and alt.get("label"):
                    alts.append({
                        "label": str(alt["label"]).strip(),
                        "confidence": round(max(0.0, min(1.0, float(alt.get("confidence") or 0.0))), 4),
                    })
            results.append({
                "predicted_label": label,
                "scientific_name": item.get("scientific_name"),
                "signal_class": sig,
                "confidence": round(conf, 4),
                "is_unknown_candidate": is_unknown,
                "requires_expert_review": is_unknown,
                "bounding_box": bbox,
                "alternatives": alts[:3],
            })
        return results


class GeminiAudioClassifierAdapter:
    """Real wildlife bioacoustic classification adapter powered by Google Gemini REST API."""

    is_simulated = False

    def __init__(self, api_key: str, model: str = "gemini-2.5-flash") -> None:
        self._api_key = api_key
        self.model_version = model
        self.model_name = f"Gemini Bioacoustic ({model})"

    def predict_from_file(self, file_path: Path, filename: str) -> dict[str, Any]:
        raw_bytes = file_path.read_bytes()
        if len(raw_bytes) > 12 * 1024 * 1024:
            raise ValueError("Audio file exceeds 12 MB inline Gemini payload limit.")

        ext = file_path.suffix.lower()
        mime_map = {
            ".wav": "audio/wav",
            ".mp3": "audio/mpeg",
            ".ogg": "audio/ogg",
            ".flac": "audio/flac",
            ".m4a": "audio/mp4",
            ".webm": "audio/webm",
        }
        mime_type = mime_map.get(ext, "audio/wav")

        prompt = (
            "You are a wildlife bioacoustics expert. Analyze this audio recording. "
            "Determine if it contains a biological wildlife call/sound, environmental noise (wind/rain/static), or uncertain acoustic signal. "
            "Return strict JSON only: "
            "{\"predicted_label\": \"Common Species Name or Environmental Noise or Unidentified Biological Call\", "
            "\"signal_class\": \"biological\" | \"environmental_noise\" | \"uncertain\", "
            "\"confidence\": 0.0_to_1.0, "
            "\"alternatives\": [{\"label\": \"Candidate Name\", \"confidence\": 0.0_to_1.0}]}. "
            f"Filename hint (use audio pixels/sound over filename): {filename}."
        )

        payload = {
            "contents": [
                {
                    "parts": [
                        {"text": prompt},
                        {
                            "inlineData": {
                                "mimeType": mime_type,
                                "data": base64.b64encode(raw_bytes).decode("ascii"),
                            }
                        },
                    ]
                }
            ],
            "generationConfig": {"temperature": 0.1, "responseMimeType": "application/json"},
        }

        data: dict[str, Any] | None = None
        used_model = self.model_version
        with httpx.Client(timeout=25.0) as client:
            for candidate_model in _model_candidates(self.model_version):
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{candidate_model}:generateContent"
                resp = client.post(url, params={"key": self._api_key}, json=payload)
                if resp.status_code == 200:
                    data = resp.json()
                    used_model = candidate_model
                    break
                if resp.status_code in (404, 429, 503):
                    continue
                raise RuntimeError(f"Gemini Audio API returned HTTP {resp.status_code}")

        if data is None:
            raise RuntimeError("No Gemini Audio model candidate succeeded (404/503).")
        self.model_version = used_model
        self.model_name = f"Gemini Bioacoustic ({used_model})"

        raw_text = _extract_candidate_text(data)
        parsed = _parse_json_object(raw_text)
        if not parsed or "predicted_label" not in parsed:
            raise ValueError("Gemini Audio API returned non-conforming JSON schema.")

        label = str(parsed.get("predicted_label") or "Unidentified Biological Call").strip()
        conf = max(0.0, min(1.0, float(parsed.get("confidence") or 0.0)))
        sig = str(parsed.get("signal_class") or "uncertain").strip().lower()
        if sig not in {"biological", "environmental_noise", "uncertain"}:
            sig = "uncertain"

        is_unknown = (sig != "environmental_noise") and (conf < 0.60 or "unidentified" in label.lower())
        alts = []
        for alt in parsed.get("alternatives") or []:
            if isinstance(alt, dict) and alt.get("label"):
                alts.append({
                    "label": str(alt["label"]).strip(),
                    "confidence": round(max(0.0, min(1.0, float(alt.get("confidence") or 0.0))), 4),
                })

        return {
            "predicted_label": label,
            "signal_class": sig,
            "confidence": round(conf, 4),
            "is_unknown_candidate": is_unknown,
            "requires_expert_review": is_unknown or sig == "uncertain",
            "alternatives": alts[:3],
        }
