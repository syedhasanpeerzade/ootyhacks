"""Comprehensive test suite for Multimodal 12-Agent Wildlife Intelligence Platform."""

from __future__ import annotations

import asyncio
import io
import math
import struct
import wave
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from multimodal.orchestrator import MultimodalOrchestrator
from multimodal.providers import analyze_bytes_with_gemini


def _make_png_bytes(rgb: tuple[int, int, int] = (40, 140, 50), size: tuple[int, int] = (240, 200)) -> bytes:
    img = Image.new("RGB", size, color=rgb)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _make_wav_bytes(freq_hz: float = 2900.0, duration_s: float = 0.4, amp: float = 0.5) -> bytes:
    sr = 16000
    n = int(sr * duration_s)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        frames = bytearray()
        for i in range(n):
            val = int(max(-1.0, min(1.0, amp * math.sin(2.0 * math.pi * freq_hz * i / sr))) * 32767)
            frames.extend(struct.pack("<h", val))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


def _make_minimal_mp4_bytes(duration_units: int = 5000, timescale: int = 1000) -> bytes:
    # Minimal synthetic ISO-BMFF container carrying mvhd + soun box markers for metadata parsing tests
    mvhd = b"\x00\x00\x00\x20mvhd\x00\x00\x00\x00" + b"\x00" * 8 + struct.pack(">II", timescale, duration_units)
    return b"\x00\x00\x00\x14ftypisom\x00\x00\x02\x00isom" + mvhd + b"\x00\x00\x00\x08soun"


def test_image_only_and_camera_only_missing_gps(client: TestClient) -> None:
    png_deer = _make_png_bytes((30, 160, 45))
    res = client.post(
        "/multimodal/analyze",
        files={"images": ("forest_deer.png", png_deer, "image/png")},
        data={"allow_network": "false", "run_sync": "true"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["overall_status"] == "completed"
    assert len(body["agents"]) == 12
    assert body["observation"]["input_modalities"] == ["image"]
    assert body["observation"]["location"]["latitude"] is None
    assert "Missing GPS coordinates." in body["master_report"]["uncertainties"]

    # Live camera only
    res_cam = client.post(
        "/multimodal/analyze",
        files={"camera_capture": ("peafowl_cam.jpg", _make_png_bytes((20, 60, 210)), "image/jpeg")},
        data={"allow_network": "false", "run_sync": "true"},
    )
    assert res_cam.status_code == 200
    cam_body = res_cam.json()
    assert cam_body["observation"]["input_modalities"] == ["camera"]
    assert cam_body["observation"]["evidence"]["images"][0]["source_channel"] == "camera"


def test_audio_only_wildlife_vs_human_speech(client: TestClient) -> None:
    # 1) High-frequency bird call WAV (offline network disabled)
    bird_wav = _make_wav_bytes(freq_hz=3100.0, duration_s=0.5, amp=0.5)
    r_bird = client.post(
        "/multimodal/analyze",
        files={"animal_audio": ("bird_whistle.wav", bird_wav, "audio/wav")},
        data={"allow_network": "false", "run_sync": "true"},
    )
    assert r_bird.status_code == 200
    b_body = r_bird.json()
    aud = b_body["observation"]["evidence"]["audio"][0]
    assert aud["classified_as"] == "wildlife_sound"
    assert aud["spectrogram_url"] is not None

    # 2) Spoken voice commentary preserved separately as unverified claim
    voice_wav = _make_wav_bytes(freq_hz=220.0, duration_s=0.4, amp=0.3)
    r_voice = client.post(
        "/multimodal/analyze",
        files={"voice_audio": ("observer_voice.wav", voice_wav, "audio/wav")},
        data={
            "voice_transcript": "I saw a tiger patrolling near the forest edge",
            "allow_network": "false",
            "run_sync": "true",
        },
    )
    assert r_voice.status_code == 200
    v_body = r_voice.json()
    v_aud = v_body["observation"]["evidence"]["audio"][0]
    assert v_aud["classified_as"] == "human_speech"
    assert "tiger" in (v_aud["speech_transcript"] or "").lower()
    assert v_body["master_report"]["inconclusive"] is True


def test_video_only_with_sampled_frames(client: TestClient) -> None:
    mp4 = _make_minimal_mp4_bytes(5000, 1000)
    f1 = _make_png_bytes((35, 165, 50))
    f2 = _make_png_bytes((55, 185, 70))
    res = client.post(
        "/multimodal/analyze",
        files=[
            ("video", ("trail_clip.mp4", mp4, "video/mp4")),
            ("video_frames", ("frame_1_deer.png", f1, "image/png")),
            ("video_frames", ("frame_2_deer.png", f2, "image/png")),
        ],
        data={"allow_network": "false", "run_sync": "true"},
    )
    assert res.status_code == 200
    body = res.json()
    vids = body["observation"]["evidence"]["videos"]
    assert len(vids) == 1
    assert vids[0]["duration_seconds"] == 5.0
    assert vids[0]["has_audio_track"] is True
    assert len(vids[0]["sampled_frame_ids"]) == 2
    assert len(body["agents"]) == 12


def test_text_only_marks_unverified_and_inconclusive(client: TestClient) -> None:
    res = client.post(
        "/multimodal/analyze",
        data={
            "text_description": "Observed a bright green pitta foraging along a mossy forest stream.",
            "manual_location": "Nilgiri Hills",
            "allow_network": "false",
            "run_sync": "true",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["observation"]["evidence"]["text_evidence"]["verification_status"] == "unverified_user_claim"
    assert body["master_report"]["inconclusive"] is True
    fact_agent = next(a for a in body["agents"] if a["agent_id"] == "agent_12_fact_check")
    assert fact_agent["status"] == "needs_verification"
    assert len(body["master_report"]["claim_distinctions"]["unverified_user_claims"]) >= 1


def test_conflicting_image_and_audio_predictions_and_report_export(client: TestClient) -> None:
    # Image strongly hints Indian Peafowl (blue-dominated filename peafowl.png),
    # while high-centroid bird audio + unknown/thrush signal predicts Malabar Whistling Thrush
    peafowl_png = _make_png_bytes((20, 45, 220))
    thrush_wav = _make_wav_bytes(freq_hz=3200.0, duration_s=0.5, amp=0.55)
    res = client.post(
        "/multimodal/analyze",
        files=[
            ("images", ("peafowl_photo.png", peafowl_png, "image/png")),
            ("animal_audio", ("thrush_call.wav", thrush_wav, "audio/wav")),
        ],
        data={
            "text_description": "Spotted deer grazing near wetland",
            "latitude": "11.685",
            "longitude": "76.132",
            "privacy_mask_gps": "true",
            "allow_network": "false",
            "run_sync": "true",
        },
    )
    assert res.status_code == 200
    body = res.json()
    fusion = body["observation"]["fusion_summary"]
    assert fusion["agreement_status"] == "conflicting"
    assert len(fusion["contradictions"]) >= 1
    assert body["master_report"]["inconclusive"] is True
    assert body["observation"]["location"]["privacy_masked"] is True

    # Test GET /runs/{run_id}, /runs, and /runs/{run_id}/report
    run_id = body["run_id"]
    assert client.get(f"/multimodal/runs/{run_id}").status_code == 200
    assert client.get(f"/multimodal/runs/{run_id}/report").status_code == 200
    runs_list = client.get("/multimodal/runs").json()
    assert any(r["run_id"] == run_id for r in runs_list)


def test_invalid_files_and_missing_payload_errors(client: TestClient) -> None:
    assert client.post("/multimodal/analyze", data={"allow_network": "false"}).status_code == 400
    r_bad_ext = client.post(
        "/multimodal/analyze",
        files={"images": ("script.exe", b"MZ123", "application/octet-stream")},
    )
    assert r_bad_ext.status_code == 400
    r_bad_lat = client.post(
        "/multimodal/analyze",
        data={"text_description": "Owl call", "latitude": "120.0", "longitude": "76.0"},
    )
    assert r_bad_lat.status_code == 422


def test_agent_failure_isolation_and_invalid_llm_json(monkeypatch, tmp_path: Path) -> None:
    # 1) Agent failure isolation test: agent_05_climate fails while other 11 & Master Report still complete
    orch = MultimodalOrchestrator(reports_dir=tmp_path)
    run = orch.create_initial_run(
        input_modalities=["image", "text"],
        text_description="Spotted deer foraging at dawn",
        latitude=11.4,
        longitude=76.7,
        manual_location="Mudumalai",
        privacy_mask_gps=True,
    )
    finished = asyncio.run(
        orch.execute_run(
            run.run_id,
            image_payloads=[(_make_png_bytes((20, 170, 40)), "deer.png", "upload")],
            audio_payloads=[],
            video_payload=None,
            video_frame_payloads=[],
            video_audio_payload=None,
            text_description="Spotted deer foraging at dawn",
            latitude=11.4,
            longitude=76.7,
            manual_location="Mudumalai",
            privacy_mask_gps=True,
            matched_habitat_dict=None,
            allow_network=False,
            agent_config={"fail_agents": ["agent_05_climate"]},
        )
    )
    assert finished.overall_status == "partial"
    failed_ag = next(a for a in finished.agents if a.agent_id == "agent_05_climate")
    assert failed_ag.status == "failed"
    assert finished.master_report is not None
    assert len(finished.agents) == 12
    assert (tmp_path / f"{run.run_id}.json").is_file()

    # 2) Invalid LLM JSON response handling (mocked malformed Gemini HTTP 200 payload)
    class _FakeResp:
        status_code = 200

        def json(self):
            return {"candidates": [{"content": {"parts": [{"text": "NOT VALID JSON AT ALL"}]}}]}

    class _FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, *args, **kwargs):
            return _FakeResp()

    monkeypatch.setenv("GEMINI_API_KEY", "test_mock_key_value_123")
    monkeypatch.setattr("multimodal.providers.httpx.AsyncClient", _FakeClient)
    api_usage: dict[str, int] = {}
    parsed = asyncio.run(
        analyze_bytes_with_gemini(
            raw_bytes=b"1234",
            mime_type="image/jpeg",
            prompt_instruction="test",
            api_usage=api_usage,
        )
    )
    assert parsed is None
    assert api_usage["gemini_invalid_responses"] == 1
