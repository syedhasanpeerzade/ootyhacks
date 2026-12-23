"""Audio loading, validation, metadata inspection, and preprocessing.

Stage 2 module for Beyond the Canopy.
Prepares wildlife audio recordings into a standardized format (mono float32,
target sample rate) for downstream species recognition and signal analysis.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import librosa
import matplotlib
import numpy as np
import soundfile as sf

# Use non-interactive backend so spectrogram rendering works inside API servers.
matplotlib.use("Agg")
import matplotlib.pyplot as plt


# Formats guaranteed to work via libsndfile without requiring an external ffmpeg binary.
NATIVE_SUPPORTED_EXTENSIONS = {".wav", ".flac", ".ogg", ".aiff", ".aif"}

# Formats that may work if librosa finds a system decoder (e.g., ffmpeg).
EXTENDED_EXTENSIONS = {".mp3", ".m4a", ".aac", ".wma"}

ALL_KNOWN_EXTENSIONS = NATIVE_SUPPORTED_EXTENSIONS | EXTENDED_EXTENSIONS

# Minimum duration (seconds) we consider usable for acoustic inspection.
# Shorter clips are still flagged instead of crashing silently.
MIN_RECOMMENDED_DURATION_SEC = 0.5

# Hard safety cap (bytes) for hackathon prototype uploads (50 MB).
MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024


class AudioValidationError(ValueError):
    """Raised when an uploaded audio file is missing, empty, unsupported, or corrupted."""


@dataclass
class AudioMetadata:
    """Metadata extracted from the original audio recording before resampling."""

    file_path: str
    file_name: str
    file_size_bytes: int
    format: str | None
    subtype: str | None
    sample_rate: int
    channels: int
    frames: int
    duration_seconds: float
    is_mono_original: bool
    warnings: list[str]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class PreprocessedAudio:
    """Container holding the validated metadata and standardized waveform."""

    waveform: np.ndarray  # 1D float32 array in [-1.0, 1.0] range (when normal audio)
    sample_rate: int
    original_metadata: AudioMetadata
    processed_wav_path: str | None = None
    peak_amplitude: float = 0.0
    rms_energy: float = 0.0


def inspect_audio_file(file_path: str | Path) -> AudioMetadata:
    """Validate basic file properties and inspect audio header metadata.

    Uses soundfile first because it reads headers quickly without decoding the
    entire waveform into memory. Falls back to librosa for extended formats
    (like MP3) if a decoder is available.
    """
    path = Path(file_path)

    if not path.exists():
        raise AudioValidationError(f"Audio file not found: {path}")
    if not path.is_file():
        raise AudioValidationError(f"Path is not a file: {path}")

    file_size = path.stat().st_size
    if file_size == 0:
        raise AudioValidationError(f"Audio file is empty (0 bytes): {path.name}")
    if file_size > MAX_FILE_SIZE_BYTES:
        raise AudioValidationError(
            f"Audio file exceeds {MAX_FILE_SIZE_BYTES // (1024 * 1024)} MB limit: "
            f"{file_size / (1024 * 1024):.1f} MB"
        )

    ext = path.suffix.lower()
    if ext not in ALL_KNOWN_EXTENSIONS:
        supported = ", ".join(sorted(ALL_KNOWN_EXTENSIONS))
        raise AudioValidationError(
            f"Unsupported audio format '{ext or '(no extension)'}'. Supported: {supported}"
        )

    warnings: list[str] = []

    try:
        info = sf.info(str(path))
        frames = int(info.frames)
        sample_rate = int(info.samplerate)
        channels = int(info.channels)
        duration = float(info.duration)
        fmt = info.format
        subtype = info.subtype
    except Exception as sf_err:
        # Native formats failing sf.info are almost certainly corrupted or disguised files.
        if ext in NATIVE_SUPPORTED_EXTENSIONS:
            raise AudioValidationError(
                f"Corrupted or unreadable {ext} audio file '{path.name}': {sf_err}"
            ) from sf_err

        # Extended format (e.g., MP3/M4A): try librosa only if a backend decoder exists.
        try:
            y_probe, sr_probe = librosa.load(str(path), sr=None, mono=False)
            sample_rate = int(sr_probe)
            if y_probe.ndim == 1:
                channels = 1
                frames = int(y_probe.shape[0])
            else:
                channels = int(y_probe.shape[0])
                frames = int(y_probe.shape[1])
            duration = frames / sample_rate if sample_rate > 0 else 0.0
            fmt = ext.lstrip(".").upper()
            subtype = None
        except Exception as lb_err:
            raise AudioValidationError(
                f"Could not decode '{path.name}' ({ext}). Install ffmpeg or convert to WAV/FLAC/OGG. "
                f"Details: {lb_err}"
            ) from lb_err

    if sample_rate <= 0 or frames <= 0 or channels <= 0:
        raise AudioValidationError(
            f"Invalid audio stream in '{path.name}': "
            f"sample_rate={sample_rate}, frames={frames}, channels={channels}"
        )

    if duration < MIN_RECOMMENDED_DURATION_SEC:
        warnings.append(
            f"Short recording ({duration:.2f}s < {MIN_RECOMMENDED_DURATION_SEC:.2f}s); "
            "species detection models usually need >= 3.0s segments."
        )

    return AudioMetadata(
        file_path=str(path.resolve()),
        file_name=path.name,
        file_size_bytes=file_size,
        format=fmt,
        subtype=subtype,
        sample_rate=sample_rate,
        channels=channels,
        frames=frames,
        duration_seconds=round(duration, 4),
        is_mono_original=(channels == 1),
        warnings=warnings,
    )


def load_and_preprocess_audio(
    file_path: str | Path,
    target_sample_rate: int | None = 48000,
    save_processed_wav: bool = False,
    processed_output_path: str | Path | None = None,
) -> PreprocessedAudio:
    """Load, validate, convert to mono float32, and resample an audio recording.

    Design decisions:
    - Mono conversion: Averaging channels matches BirdNET and standard bioacoustic
      pipelines while preventing channel-phase duplication issues.
    - Resampling: Defaults to 48 kHz (BirdNET v2.4 default) but is configurable so
      Stage 3 can match whatever sample rate the installed model requires (e.g., 32 kHz
      for BirdNET+ v3.0).
    - No aggressive peak normalization: Preserving real amplitude levels helps the
      signal analysis module detect truly silent or heavily clipped recordings.
      Only NaN/Inf values are rejected as corrupted data.
    """
    metadata = inspect_audio_file(file_path)
    path = Path(metadata.file_path)

    # Load waveform preserving original sample rate and channels first.
    try:
        audio_data, orig_sr = sf.read(str(path), dtype="float32", always_2d=True)
        # soundfile returns shape (samples, channels)
        if audio_data.size == 0:
            raise AudioValidationError(f"Audio file decoded to 0 samples: {path.name}")
        mono = audio_data.mean(axis=1).astype(np.float32)
    except AudioValidationError:
        raise
    except Exception:
        # Fallback to librosa for extended formats decoded via ffmpeg/audioread.
        try:
            y, orig_sr = librosa.load(str(path), sr=None, mono=True)
            mono = np.asarray(y, dtype=np.float32)
        except Exception as exc:
            raise AudioValidationError(
                f"Failed to decode waveform from '{path.name}': {exc}"
            ) from exc

    if mono.size == 0:
        raise AudioValidationError(f"Decoded waveform is empty: {path.name}")

    # Reject corrupted numerical payloads.
    if not np.isfinite(mono).all():
        raise AudioValidationError(
            f"Audio file '{path.name}' contains NaN or Inf sample values."
        )

    # Resample only when requested and needed.
    final_sr = int(orig_sr)
    if target_sample_rate is not None and int(orig_sr) != int(target_sample_rate):
        mono = librosa.resample(
            mono,
            orig_sr=int(orig_sr),
            target_sr=int(target_sample_rate),
            res_type="soxr_hq",
        ).astype(np.float32)
        final_sr = int(target_sample_rate)

    peak_amp = float(np.max(np.abs(mono))) if mono.size else 0.0
    rms_energy = float(np.sqrt(np.mean(np.square(mono)))) if mono.size else 0.0

    if peak_amp == 0.0:
        metadata.warnings.append("Recording appears completely silent (peak amplitude = 0.0).")
    elif peak_amp >= 0.99:
        metadata.warnings.append(
            f"Recording may be clipped (peak amplitude = {peak_amp:.3f})."
        )

    # Optionally write standardized WAV for tools/models that expect a file path.
    out_wav_str: str | None = None
    if save_processed_wav:
        if processed_output_path is None:
            out_path = path.with_name(f"{path.stem}_processed_{final_sr}hz.wav")
        else:
            out_path = Path(processed_output_path)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        # Clip safely to [-1, 1] before writing PCM_16 WAV to avoid wrap-around distortion.
        sf.write(str(out_path), np.clip(mono, -1.0, 1.0), final_sr, subtype="PCM_16")
        out_wav_str = str(out_path.resolve())

    return PreprocessedAudio(
        waveform=mono,
        sample_rate=final_sr,
        original_metadata=metadata,
        processed_wav_path=out_wav_str,
        peak_amplitude=round(peak_amp, 6),
        rms_energy=round(rms_energy, 6),
    )


def generate_spectrogram(
    waveform: np.ndarray,
    sample_rate: int,
    output_path: str | Path,
    title: str = "Audio Log-Mel Spectrogram",
    n_mels: int = 128,
    fmin: float = 50.0,
    fmax: float | None = None,
) -> str:
    """Render and save a log-Mel spectrogram PNG for visual review.

    Why log-Mel spectrogram?
    - Bird, frog, and insect vocalizations appear as distinct harmonic sweeps
      or pulses, while wind/rain noise appears as diffuse low/broadband energy.
    - Logarithmic frequency scaling aligns well with bioacoustic perception.
    """
    if waveform.size == 0:
        raise AudioValidationError("Cannot generate spectrogram from an empty waveform.")

    out_path = Path(output_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    # Cap fmax at the Nyquist frequency (sample_rate / 2).
    nyquist = sample_rate / 2.0
    effective_fmax = min(fmax, nyquist) if fmax is not None else min(15000.0, nyquist)
    effective_fmin = min(fmin, max(0.0, effective_fmax - 10.0))

    # Handle very short waveforms safely by shrinking n_fft if necessary.
    n_fft = min(2048, max(256, int(2 ** np.floor(np.log2(max(256, len(waveform)))))))
    hop_length = max(64, n_fft // 4)

    mel_spec = librosa.feature.melspectrogram(
        y=waveform,
        sr=sample_rate,
        n_fft=n_fft,
        hop_length=hop_length,
        n_mels=n_mels,
        fmin=effective_fmin,
        fmax=effective_fmax,
        power=2.0,
    )
    # Use a small floor reference so completely silent audio renders flat without NaN.
    ref = float(np.max(mel_spec)) if np.max(mel_spec) > 0 else 1.0
    mel_db = librosa.power_to_db(mel_spec, ref=ref, top_db=80.0)

    fig, ax = plt.subplots(figsize=(10, 4), dpi=140)
    img = librosa.display.specshow(
        mel_db,
        x_axis="time",
        y_axis="mel",
        sr=sample_rate,
        hop_length=hop_length,
        fmin=effective_fmin,
        fmax=effective_fmax,
        ax=ax,
        cmap="magma",
    )
    fig.colorbar(img, ax=ax, format="%+2.0f dB")
    ax.set_title(title)
    ax.set_xlabel("Time (s)")
    ax.set_ylabel("Frequency (Hz)")
    fig.tight_layout()
    fig.savefig(str(out_path), bbox_inches="tight")
    plt.close(fig)

    return str(out_path.resolve())
