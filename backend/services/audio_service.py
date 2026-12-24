"""Audio intelligence service: validation, feature extraction, spectrogram generation, and model adapter."""

import hashlib
import logging
import math
import shutil
import wave
from pathlib import Path
from typing import Any, Protocol

logger = logging.getLogger(__name__)

import numpy as np

# Optional heavy audio dependencies with graceful runtime fallback (e.g., if numba/librosa lacks a wheel).
try:
    import librosa  # type: ignore
    import librosa.display  # type: ignore

    HAS_LIBROSA = True
except Exception:
    librosa = None
    HAS_LIBROSA = False

try:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt  # type: ignore

    HAS_MATPLOTLIB = True
except Exception:
    plt = None
    HAS_MATPLOTLIB = False


SUPPORTED_AUDIO_EXTENSIONS = {".wav", ".mp3", ".ogg", ".flac", ".m4a"}
UNKNOWN_CONFIDENCE_THRESHOLD = 0.60


class AudioModelAdapter(Protocol):
    """Replaceable interface for plugging in a real wildlife bioacoustics model (e.g., BirdNET)."""

    model_name: str
    model_version: str
    is_simulated: bool

    def predict(self, features: dict[str, Any], filename: str) -> dict[str, Any]:
        ...


class DemoAudioClassifierAdapter:
    """Deterministic demo classifier used when no pretrained wildlife model is configured.

    IMPORTANT: This is NOT a real wildlife species identification model.
    It produces clearly labeled demo predictions derived from extracted acoustic features
    and simple heuristics so the end-to-end pipeline works during the hackathon.
    """

    model_name = "DemoBioacousticAdapter"
    model_version = "demo-1.0"
    is_simulated = True

    def predict(self, features: dict[str, Any], filename: str) -> dict[str, Any]:
        name_lower = filename.lower()
        rms = float(features.get("rms_energy_mean", 0.05))
        centroid = float(features.get("spectral_centroid_mean", 1800.0))
        zcr = float(features.get("zero_crossing_rate_mean", 0.08))

        # Check explicit demo filename hints first for predictable hackathon demos.
        if any(k in name_lower for k in ("noise", "wind", "rain", "traffic", "static")):
            return {
                "predicted_label": "Environmental Noise",
                "signal_class": "environmental_noise",
                "confidence": 0.91,
                "is_unknown_candidate": False,
                "requires_expert_review": False,
                "alternatives": [{"label": "Wind / Rain Interference", "confidence": 0.06}],
            }

        if any(k in name_lower for k in ("unknown", "mystery", "unid", "anomaly")):
            return {
                "predicted_label": "Unidentified Biological Call",
                "signal_class": "uncertain",
                "confidence": 0.38,
                "is_unknown_candidate": True,
                "requires_expert_review": True,
                "alternatives": [
                    {"label": "Malabar Whistling Thrush", "confidence": 0.24},
                    {"label": "Indian Scops Owl", "confidence": 0.19},
                ],
            }

        # Acoustic heuristic for environmental noise (very low energy or flat low-centroid rumble).
        if rms < 0.008 or (centroid < 450.0 and zcr < 0.02):
            return {
                "predicted_label": "Environmental Noise",
                "signal_class": "environmental_noise",
                "confidence": 0.84,
                "is_unknown_candidate": False,
                "requires_expert_review": False,
                "alternatives": [{"label": "Ambient Background", "confidence": 0.11}],
            }

        # Deterministic selection across demo wildlife labels using acoustic profile.
        if centroid > 2800.0:
            return {
                "predicted_label": "Malabar Whistling Thrush",
                "signal_class": "biological",
                "confidence": 0.86,
                "is_unknown_candidate": False,
                "requires_expert_review": False,
                "alternatives": [
                    {"label": "Indian Pitta", "confidence": 0.08},
                    {"label": "Asian Paradise Flycatcher", "confidence": 0.04},
                ],
            }
        if centroid > 1800.0:
            return {
                "predicted_label": "Indian Pitta",
                "signal_class": "biological",
                "confidence": 0.78,
                "is_unknown_candidate": False,
                "requires_expert_review": False,
                "alternatives": [
                    {"label": "Malabar Whistling Thrush", "confidence": 0.12},
                    {"label": "Indian Peafowl", "confidence": 0.06},
                ],
            }
        if centroid > 1000.0:
            return {
                "predicted_label": "Indian Scops Owl",
                "signal_class": "biological",
                "confidence": 0.52,
                "is_unknown_candidate": True,
                "requires_expert_review": True,
                "alternatives": [
                    {"label": "Brown Wood Owl", "confidence": 0.27},
                    {"label": "Unidentified Biological Call", "confidence": 0.14},
                ],
            }

        return {
            "predicted_label": "Unidentified Biological Call",
            "signal_class": "uncertain",
            "confidence": 0.44,
            "is_unknown_candidate": True,
            "requires_expert_review": True,
            "alternatives": [
                {"label": "Indian Elephant", "confidence": 0.22},
                {"label": "Gaur", "confidence": 0.16},
            ],
        }


def validate_audio_extension(filename: str) -> None:
    """Validate that an uploaded audio filename has a supported extension."""
    ext = Path(filename).suffix.lower()
    if ext not in SUPPORTED_AUDIO_EXTENSIONS:
        raise ValueError(
            f"Unsupported audio format '{ext}'. Supported formats: {', '.join(sorted(SUPPORTED_AUDIO_EXTENSIONS))}."
        )


def _load_wav_fallback(file_path: Path) -> tuple[np.ndarray, int]:
    """Read PCM WAV files using stdlib wave when librosa is not installed."""
    with wave.open(str(file_path), "rb") as wf:
        sr = wf.getframerate()
        n_channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        raw = wf.readframes(wf.getnframes())

    if sampwidth == 2:
        data = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    elif sampwidth == 1:
        data = (np.frombuffer(raw, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
    else:
        data = np.frombuffer(raw, dtype=np.int32).astype(np.float32) / 2147483648.0

    if n_channels > 1:
        data = data.reshape(-1, n_channels).mean(axis=1)
    if data.size == 0:
        data = np.zeros(sr or 22050, dtype=np.float32)
    return data, sr or 22050


def extract_audio_features(file_path: Path) -> tuple[dict[str, Any], list[float], np.ndarray | None, int]:
    """Extract acoustic summary features and an embedding vector from an audio file."""
    y: np.ndarray | None = None
    sr = 22050

    if HAS_LIBROSA:
        try:
            y, sr = librosa.load(str(file_path), sr=22050, mono=True, duration=30.0)
        except Exception:
            y = None

    if y is None and file_path.suffix.lower() == ".wav":
        try:
            y, sr = _load_wav_fallback(file_path)
        except Exception:
            y = None

    if y is not None and y.size > 0:
        duration_sec = float(len(y)) / float(sr)
        if HAS_LIBROSA:
            rms = float(np.mean(librosa.feature.rms(y=y)))
            centroid = float(np.mean(librosa.feature.spectral_centroid(y=y, sr=sr)))
            zcr = float(np.mean(librosa.feature.zero_crossing_rate(y)))
            mfcc = librosa.feature.mfcc(y=y, sr=sr, n_mfcc=13)
            mfcc_mean = [round(float(v), 4) for v in np.mean(mfcc, axis=1)]
            extractor = "librosa"
        else:
            rms = float(np.sqrt(np.mean(np.square(y))))
            spectrum = np.abs(np.fft.rfft(y))
            freqs = np.fft.rfftfreq(len(y), d=1.0 / sr)
            denom = float(np.sum(spectrum)) + 1e-9
            centroid = float(np.sum(freqs * spectrum) / denom)
            zcr = float(np.mean(np.abs(np.diff(np.sign(y)))) / 2.0)
            # Compact 13-band log-energy summary vector as an MFCC-style fallback embedding.
            bands = np.array_split(spectrum, 13)
            mfcc_mean = [round(float(math.log1p(np.mean(b))), 4) for b in bands]
            extractor = "numpy_fallback"

        features = {
            "duration_seconds": round(duration_sec, 3),
            "sample_rate": int(sr),
            "rms_energy_mean": round(rms, 6),
            "spectral_centroid_mean": round(centroid, 2),
            "zero_crossing_rate_mean": round(zcr, 6),
            "mfcc_mean": mfcc_mean,
            "feature_extractor": extractor,
        }
        # Normalize a compact 8-dim embedding for clustering.
        vec = np.array([rms * 10.0, centroid / 4000.0, zcr * 10.0] + mfcc_mean[:5], dtype=np.float32)
        norm = float(np.linalg.norm(vec))
        embedding = (vec / norm).tolist() if norm > 1e-8 else vec.tolist()
        return features, [round(float(x), 5) for x in embedding], y, sr

    # Non-WAV file when librosa is unavailable: derive deterministic placeholder metadata.
    digest = hashlib.sha256(file_path.read_bytes()).digest()
    pseudo_centroid = 600.0 + (digest[0] / 255.0) * 3200.0
    features = {
        "duration_seconds": None,
        "sample_rate": None,
        "rms_energy_mean": round(0.02 + (digest[1] / 255.0) * 0.15, 6),
        "spectral_centroid_mean": round(pseudo_centroid, 2),
        "zero_crossing_rate_mean": round(0.03 + (digest[2] / 255.0) * 0.12, 6),
        "feature_extractor": "metadata_fallback_no_librosa",
    }
    embedding = [round((digest[i] / 255.0) * 2.0 - 1.0, 5) for i in range(8)]
    return features, embedding, None, sr


def generate_spectrogram(
    y: np.ndarray | None,
    sr: int,
    output_path: Path,
    title: str = "Audio Spectrogram",
) -> bool:
    """Render and save a spectrogram PNG using Matplotlib (with Librosa mel-spectrogram when available)."""
    if not HAS_MATPLOTLIB or y is None or y.size < 32:
        return False

    try:
        fig, ax = plt.subplots(figsize=(8, 3.6), dpi=120)
        if HAS_LIBROSA:
            S = librosa.feature.melspectrogram(y=y, sr=sr, n_mels=64)
            S_dB = librosa.power_to_db(S, ref=np.max)
            img = librosa.display.specshow(S_dB, sr=sr, x_axis="time", y_axis="mel", ax=ax, cmap="magma")
            fig.colorbar(img, ax=ax, format="%+2.0f dB")
        else:
            ax.specgram(y, NFFT=min(256, len(y)), Fs=sr, noverlap=min(128, len(y) // 4), cmap="magma")
            ax.set_xlabel("Time (s)")
            ax.set_ylabel("Frequency (Hz)")
        ax.set_title(title)
        fig.tight_layout()
        output_path.parent.mkdir(parents=True, exist_ok=True)
        fig.savefig(str(output_path), format="png")
        plt.close(fig)
        return True
    except Exception:
        return False


def analyze_audio_file(
    file_path: Path,
    original_filename: str,
    spectrogram_output_path: Path,
    adapter: AudioModelAdapter | None = None,
) -> dict[str, Any]:
    """Run full audio analysis pipeline via the configured model adapter."""
    if adapter is None:
        try:
            from services.aiml_integration import analyze_audio, is_external_pipeline_available

            if is_external_pipeline_available():
                integrated = analyze_audio(file_path, file_path.stem)
                features = integrated.pop("features")
                integrated_spectrogram = integrated.pop("spectrogram_path", None)
                embedding = integrated.pop("embedding")
                prediction = {key: integrated.pop(key) for key in (
                    "predicted_label", "signal_class", "confidence", "is_unknown_candidate",
                    "requires_expert_review", "alternatives",
                )}
                spectrogram_created = False
                if integrated_spectrogram:
                    source = Path(integrated_spectrogram)
                    if source.is_file():
                        spectrogram_output_path.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(source, spectrogram_output_path)
                        spectrogram_created = True
                return {
                    "features": features,
                    "embedding": embedding,
                    "spectrogram_created": spectrogram_created,
                    "prediction": prediction,
                    "model_name": integrated["model_name"],
                    "model_version": integrated["model_version"],
                    "is_simulated": integrated["is_simulated"],
                    "aiml_result": integrated["aiml_result"],
                }
        except (FileNotFoundError, ModuleNotFoundError, RuntimeError) as exc:
            logger.warning("External AIML audio pipeline unavailable (%s); trying Gemini/local adapter.", exc)

    features, embedding, y, sr = extract_audio_features(file_path)
    spectrogram_created = generate_spectrogram(
        y=y,
        sr=sr,
        output_path=spectrogram_output_path,
        title=f"Spectrogram: {original_filename}",
    )

    if adapter is None:
        from services.gemini_adapter import GeminiAudioClassifierAdapter, get_gemini_config

        gemini_key, gemini_model = get_gemini_config()
        if gemini_key:
            try:
                gem_adapter = GeminiAudioClassifierAdapter(gemini_key, gemini_model)
                prediction = gem_adapter.predict_from_file(file_path, original_filename)
                return {
                    "features": features,
                    "embedding": embedding,
                    "spectrogram_created": spectrogram_created,
                    "prediction": prediction,
                    "model_name": gem_adapter.model_name,
                    "model_version": gem_adapter.model_version,
                    "is_simulated": False,
                }
            except Exception as exc:
                logger.warning("Gemini Audio call failed (%s); falling back to DemoAudioClassifierAdapter.", exc)

    active_adapter = adapter or DemoAudioClassifierAdapter()
    prediction = active_adapter.predict(features, original_filename)

    return {
        "features": features,
        "embedding": embedding,
        "spectrogram_created": spectrogram_created,
        "prediction": prediction,
        "model_name": active_adapter.model_name,
        "model_version": active_adapter.model_version,
        "is_simulated": active_adapter.is_simulated,
    }
