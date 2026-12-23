"""Signal quality assessment and rule-based acoustic activity indicators.

Stage 5 module for Beyond the Canopy.

IMPORTANT HONESTY NOTE:
This module does NOT claim to be a trained noise classifier. Without a labelled
Western Ghats noise/wildlife dataset and held-out evaluation, we compute transparent
DSP quality metrics (silence, clipping, SNR proxy, spectral flatness, frequency band
energy) to flag obvious recording problems and provide supporting evidence alongside
BirdNET model outputs. Uncertain cases are explicitly kept ambiguous.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any

import librosa
import numpy as np


@dataclass
class SignalAssessment:
    """Transparent DSP-based recording quality and activity assessment."""

    duration_seconds: float
    rms_energy: float
    rms_dbfs: float | None
    peak_amplitude: float
    clipping_ratio: float
    silence_ratio: float
    snr_proxy_db: float | None
    spectral_flatness_mean: float
    spectral_centroid_hz: float
    low_band_energy_ratio: float   # < 500 Hz (wind, vehicles, rumble)
    bio_band_energy_ratio: float   # 500 Hz - 10 kHz (most birds, frogs, insects)
    high_band_energy_ratio: float  # > 10 kHz (some insects/bats/electronic hiss)
    quality_status: str            # "good" | "poor" | "unusable"
    activity_hint: str             # "likely_biological" | "likely_noise" | "silent" | "uncertain"
    suspected_noise_type: str | None
    issues: list[str]
    notes: list[str]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def assess_signal(waveform: np.ndarray, sample_rate: int) -> SignalAssessment:
    """Analyze recording quality and coarse spectral characteristics.

    Metrics computed:
    - rms_dbfs: Overall loudness relative to full scale (0 dBFS = max digital level).
    - clipping_ratio: Fraction of samples near +/- 1.0 (digital distortion).
    - silence_ratio: Fraction of short frames below -50 dBFS (or near-zero energy).
    - snr_proxy_db: Difference between 90th and 20th percentile frame RMS in dB.
      This is a rough contrast proxy, NOT a true ground-truth SNR measurement.
    - spectral_flatness_mean: Near 0 = tonal/harmonic (often bird calls/whistles);
      near 1 = flat broadband noise (rain, static, wind hiss).
    - Band energy ratios: Fraction of spectral power in low/bio/high bands.
    """
    duration = float(len(waveform) / sample_rate) if sample_rate > 0 else 0.0
    issues: list[str] = []
    notes: list[str] = []

    if waveform.size == 0 or sample_rate <= 0:
        return SignalAssessment(
            duration_seconds=0.0,
            rms_energy=0.0,
            rms_dbfs=None,
            peak_amplitude=0.0,
            clipping_ratio=0.0,
            silence_ratio=1.0,
            snr_proxy_db=None,
            spectral_flatness_mean=0.0,
            spectral_centroid_hz=0.0,
            low_band_energy_ratio=0.0,
            bio_band_energy_ratio=0.0,
            high_band_energy_ratio=0.0,
            quality_status="unusable",
            activity_hint="silent",
            suspected_noise_type="silence",
            issues=["Recording contains no audio samples."],
            notes=[],
        )

    peak = float(np.max(np.abs(waveform)))
    rms = float(np.sqrt(np.mean(np.square(waveform))))
    rms_dbfs = round(float(20.0 * np.log10(rms)), 2) if rms > 1e-10 else None
    clipping_ratio = float(np.mean(np.abs(waveform) >= 0.99))

    # Frame-level RMS for silence ratio and dynamic contrast (SNR proxy).
    frame_length = min(2048, max(256, len(waveform)))
    hop_length = max(64, frame_length // 4)
    frame_rms = librosa.feature.rms(
        y=waveform, frame_length=frame_length, hop_length=hop_length
    )[0]

    # Silence threshold: ~ -50 dBFS (0.00316 linear amplitude).
    silence_ratio = float(np.mean(frame_rms < 0.00316))

    if np.max(frame_rms) > 1e-8:
        p90 = float(np.percentile(frame_rms, 90))
        p20 = max(float(np.percentile(frame_rms, 20)), 1e-8)
        snr_proxy_db: float | None = round(float(20.0 * np.log10(p90 / p20)), 2)
    else:
        snr_proxy_db = None

    # Spectral features via STFT power spectrum.
    n_fft = min(2048, max(256, int(2 ** np.floor(np.log2(max(256, len(waveform)))))))
    stft_mag = np.abs(librosa.stft(waveform, n_fft=n_fft, hop_length=hop_length))
    power = np.square(stft_mag)
    total_power = float(np.sum(power))

    if total_power > 1e-12:
        freqs = librosa.fft_frequencies(sr=sample_rate, n_fft=n_fft)
        low_mask = freqs < 500.0
        bio_mask = (freqs >= 500.0) & (freqs <= 10000.0)
        high_mask = freqs > 10000.0

        low_ratio = float(np.sum(power[low_mask, :]) / total_power)
        bio_ratio = float(np.sum(power[bio_mask, :]) / total_power)
        high_ratio = float(np.sum(power[high_mask, :]) / total_power)

        flatness = librosa.feature.spectral_flatness(S=stft_mag + 1e-10)[0]
        flatness_mean = float(np.mean(flatness))

        centroid = librosa.feature.spectral_centroid(S=stft_mag, sr=sample_rate)[0]
        centroid_mean = float(np.mean(centroid))
    else:
        low_ratio = 0.0
        bio_ratio = 0.0
        high_ratio = 0.0
        flatness_mean = 0.0
        centroid_mean = 0.0

    # --- Recording quality checks ---
    quality_status = "good"
    if peak < 1e-4 or silence_ratio >= 0.98:
        quality_status = "unusable"
        issues.append("Recording is silent or near-silent.")
    else:
        if duration < 1.0:
            quality_status = "poor"
            issues.append(f"Very short duration ({duration:.2f}s); limited context for detection.")
        if clipping_ratio >= 0.01:
            quality_status = "poor"
            issues.append(f"Noticeable audio clipping ({clipping_ratio * 100:.1f}% of samples).")
        if rms_dbfs is not None and rms_dbfs < -45.0:
            quality_status = "poor"
            issues.append(f"Very low overall level ({rms_dbfs:.1f} dBFS).")
        if snr_proxy_db is not None and snr_proxy_db < 3.0 and flatness_mean > 0.25:
            quality_status = "poor"
            issues.append(
                f"Low dynamic contrast ({snr_proxy_db:.1f} dB proxy) with broadband noise."
            )

    # --- Coarse heuristic activity hint (NOT a trained classifier) ---
    suspected_noise_type: str | None = None
    if peak < 1e-4 or silence_ratio >= 0.98:
        activity_hint = "silent"
        suspected_noise_type = "silence"
        notes.append("No measurable acoustic energy detected.")
    elif clipping_ratio >= 0.05:
        activity_hint = "likely_noise"
        suspected_noise_type = "clipping_distortion"
        notes.append("Severe clipping can mask or mimic biological calls.")
    elif low_ratio >= 0.70:
        activity_hint = "likely_noise"
        suspected_noise_type = "low_frequency_rumble_or_wind"
        notes.append(
            f"{low_ratio * 100:.0f}% of spectral power is below 500 Hz (typical of wind/traffic)."
        )
    elif flatness_mean >= 0.35 and (snr_proxy_db is None or snr_proxy_db < 6.0):
        activity_hint = "likely_noise"
        suspected_noise_type = "broadband_background_noise"
        notes.append(
            f"High spectral flatness ({flatness_mean:.2f}) with low contrast suggests rain/static/ambient noise."
        )
    elif (bio_ratio >= 0.55 and flatness_mean < 0.20) or (
        bio_ratio >= 0.45 and snr_proxy_db is not None and snr_proxy_db >= 8.0
    ):
        activity_hint = "likely_biological"
        notes.append(
            f"Energy concentrated in 0.5–10 kHz bioacoustic band ({bio_ratio * 100:.0f}%) "
            f"with structured/tonal spectrum (flatness={flatness_mean:.2f})."
        )
    else:
        activity_hint = "uncertain"
        notes.append(
            "Acoustic cues are mixed; relying on species model evidence and human review."
        )

    return SignalAssessment(
        duration_seconds=round(duration, 4),
        rms_energy=round(rms, 6),
        rms_dbfs=rms_dbfs,
        peak_amplitude=round(peak, 6),
        clipping_ratio=round(clipping_ratio, 6),
        silence_ratio=round(silence_ratio, 4),
        snr_proxy_db=snr_proxy_db,
        spectral_flatness_mean=round(flatness_mean, 4),
        spectral_centroid_hz=round(centroid_mean, 1),
        low_band_energy_ratio=round(low_ratio, 4),
        bio_band_energy_ratio=round(bio_ratio, 4),
        high_band_energy_ratio=round(high_ratio, 4),
        quality_status=quality_status,
        activity_hint=activity_hint,
        suspected_noise_type=suspected_noise_type,
        issues=issues,
        notes=notes,
    )
