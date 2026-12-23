"""Comprehensive API tests for the Biodiversity Monitoring Platform backend."""

from datetime import datetime, timezone

from database import build_engine_config
from services.priority_service import calculate_priority_score
from tests.conftest import make_png_bytes, make_wav_bytes


def test_supabase_database_url_normalization():
    url, connect_args, engine_kwargs = build_engine_config(
        "postgresql://postgres.demo:secret@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require"
    )
    assert url.startswith("postgresql+pg8000://")
    assert "sslmode" not in url
    assert "ssl_context" in connect_args
    assert engine_kwargs.get("pool_pre_ping") is True


def test_health_and_database(client):
    resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["database"] == "connected"


def test_audio_upload_species_and_noise(client):
    # Known-style wildlife audio upload
    wav_bird = make_wav_bytes(freq_hz=3000.0, duration_sec=0.4, amplitude=0.5)
    r_bird = client.post(
        "/audio/analyze",
        files={"file": ("bird_call.wav", wav_bird, "audio/wav")},
        data={"latitude": "11.68", "longitude": "76.13"},
    )
    assert r_bird.status_code == 201
    b_bird = r_bird.json()
    assert b_bird["is_simulated_prediction"] is False
    assert b_bird["model_name"] == "BirdNET"
    assert "predicted_species" in b_bird
    assert 0.0 <= b_bird["confidence"] <= 1.0

    # A filename hint must not force a noise label; the real pipeline reports
    # whichever open-set result its audio and DSP evidence support.
    wav_noise = make_wav_bytes(freq_hz=200.0, duration_sec=0.4, amplitude=0.05)
    r_noise = client.post(
        "/audio/analyze",
        files={"file": ("wind_noise.wav", wav_noise, "audio/wav")},
    )
    assert r_noise.status_code == 201
    b_noise = r_noise.json()
    assert b_noise["is_simulated_prediction"] is False
    assert b_noise["signal_class"] in {"biological", "environmental_noise", "uncertain"}

    # Invalid file extension rejected
    r_bad = client.post(
        "/audio/analyze",
        files={"file": ("notes.txt", b"not audio", "text/plain")},
    )
    assert r_bad.status_code == 400


def test_audio_unknown_candidate_and_clustering(client):
    wav = make_wav_bytes(freq_hz=1500.0, duration_sec=0.4, amplitude=0.4)
    obs_ids = []
    det_ids = []
    for i in range(2):
        r = client.post(
            "/audio/analyze",
            files={"file": (f"unknown_call_{i}.wav", wav, "audio/wav")},
            data={"latitude": "11.69", "longitude": "76.14"},
        )
        assert r.status_code == 201
        data = r.json()
        assert data["is_unknown_candidate"] is True
        obs_ids.append(data["observation_id"])
        det_ids.append(data["detection"]["id"])

    # Noise should never show up in /discoveries/unknown
    wav_noise = make_wav_bytes(freq_hz=180.0, duration_sec=0.3, amplitude=0.02)
    client.post("/audio/analyze", files={"file": ("rain_noise.wav", wav_noise, "audio/wav")})

    unk_resp = client.get("/discoveries/unknown")
    assert unk_resp.status_code == 200
    unk_items = unk_resp.json()
    assert len(unk_items) == 2
    assert all("expert verification" in item["label_notice"].lower() for item in unk_items)

    # Run DBSCAN clustering with close embeddings
    cluster_resp = client.post(
        "/discoveries/cluster",
        json={
            "eps": 0.35,
            "min_samples": 2,
            "custom_embeddings": [
                {"detection_id": det_ids[0], "embedding": [0.5, 0.5, 0.2, 0.1]},
                {"detection_id": det_ids[1], "embedding": [0.52, 0.48, 0.21, 0.1]},
            ],
        },
    )
    assert cluster_resp.status_code == 200
    c_body = cluster_resp.json()
    assert c_body["clusters_created_or_updated"] == 1
    assert c_body["clusters"][0]["recurrence_score"] > 0

    clusters_list = client.get("/discoveries/clusters")
    assert clusters_list.status_code == 200
    assert len(clusters_list.json()) == 1


def test_image_upload_and_detection(client):
    img_bytes = make_png_bytes(color=(30, 150, 50))
    resp = client.post(
        "/images/analyze",
        files={"file": ("camera_trap_deer.png", img_bytes, "image/png")},
        data={"latitude": "15.32", "longitude": "75.71"},
    )
    assert resp.status_code == 201
    body = resp.json()
    assert body["image_width"] == 128
    assert body["image_height"] == 96
    assert body["is_simulated_prediction"] is False
    if body["model_name"] == "BioCLIP (unavailable)":
        assert body["detections"] == []
        assert body["status"] == "uncertain"
    else:
        # BioCLIP classifies but does not provide object boxes.
        assert all(item["bounding_box"] is None for item in body["detections"])


def test_ecology_context_and_fusion(client):
    # Create an audio + image observation with matching event metadata
    ts = datetime.now(timezone.utc).isoformat()
    wav = make_wav_bytes(freq_hz=3100.0, duration_sec=0.35, amplitude=0.5)
    img = make_png_bytes(color=(30, 60, 180))

    r_aud = client.post(
        "/audio/analyze",
        files={"file": ("unknown_evt.wav", wav, "audio/wav")},
        data={"latitude": "11.685", "longitude": "76.132", "event_group_id": "EVT-1", "observed_at": ts},
    )
    r_img = client.post(
        "/images/analyze",
        files={"file": ("unknown_evt.png", img, "image/png")},
        data={"latitude": "11.6851", "longitude": "76.1321", "event_group_id": "EVT-1", "observed_at": ts},
    )
    assert r_aud.status_code == 201 and r_img.status_code == 201
    aud_id = r_aud.json()["observation_id"]
    img_id = r_img.json()["observation_id"]

    # Attach ecological context without inventing significance score
    ctx_resp = client.post(
        "/ecology/context",
        json={
            "observation_id": aud_id,
            "habitat_name": "Test Wetland",
            "habitat_category": "wetland",
            "latitude": 11.685,
            "longitude": 76.132,
        },
    )
    assert ctx_resp.status_code == 201
    assert ctx_resp.json()["habitat"]["significance_score"] is None
    assert "left null" in ctx_resp.json()["data_completeness_note"]

    # Fuse matching observations
    fuse_resp = client.post(
        "/observations/fuse",
        json={"audio_observation_id": aud_id, "image_observation_id": img_id},
    )
    assert fuse_resp.status_code == 201
    f_body = fuse_resp.json()
    assert f_body["metadata_match"]["metadata_matched"] is True
    assert f_body["audio_prediction"]["predicted_label"] == r_aud.json()["predicted_species"]
    image_detections = r_img.json()["detections"]
    expected_image_label = (
        max(image_detections, key=lambda item: item["confidence"])["predicted_label"]
        if image_detections
        else "No Detection"
    )
    assert f_body["image_prediction"]["predicted_label"] == expected_image_label

    # Reject fusion of unrelated observations
    r_far = client.post(
        "/images/analyze",
        files={"file": ("far_cam.png", img, "image/png")},
        data={"latitude": "28.60", "longitude": "77.20", "observed_at": "2025-01-01T00:00:00+00:00"},
    )
    r_bad_fuse = client.post(
        "/observations/fuse",
        json={"audio_observation_id": aud_id, "image_observation_id": r_far.json()["observation_id"]},
    )
    assert r_bad_fuse.status_code == 400


def test_priority_scoring_weights_and_missing_evidence():
    # Missing optional evidence contributes 0.0 (not treated as high importance).
    res_missing = calculate_priority_score(
        confidence=0.40,
        signal_class="uncertain",
        is_unknown_candidate=True,
    )
    assert res_missing.factors["recurrence"].evidence_available is False
    assert res_missing.factors["habitat_significance"].weighted_contribution == 0.0
    assert res_missing.factors["cross_modal_evidence"].weighted_contribution == 0.0
    assert 0.0 < res_missing.priority_score <= 35.0

    # Full evidence increases priority meaningfully.
    res_full = calculate_priority_score(
        confidence=0.30,
        signal_class="uncertain",
        is_unknown_candidate=True,
        recurrence_score=0.80,
        habitat_significance=0.90,
        has_supporting_cross_modal=True,
        cross_modal_agreement="both_unknown",
    )
    assert res_full.priority_score >= 75.0
    assert res_full.priority_category == "critical"


def test_dashboard_summary_and_endpoints(client):
    wav = make_wav_bytes(freq_hz=3000.0, duration_sec=0.3, amplitude=0.5)
    client.post(
        "/audio/analyze",
        files={"file": ("unknown_dash.wav", wav, "audio/wav")},
        data={"latitude": "11.68", "longitude": "76.13"},
    )
    summary = client.get("/dashboard/summary")
    assert summary.status_code == 200
    s = summary.json()
    assert s["total_observations"] == 1
    assert s["unknown_candidate_count"] == 1

    assert client.get("/dashboard/recent-observations").status_code == 200
    assert len(client.get("/dashboard/locations").json()) == 1
    assert len(client.get("/dashboard/alerts").json()) == 1
