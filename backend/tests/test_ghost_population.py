"""Automated verification suite for Ghost Population offline intelligence & FastAPI integration."""

from __future__ import annotations

import hashlib
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from ghost_population import DATASETS_DIR
from ghost_population.data_cleaner import clean_datasets
from ghost_population.data_loader import load_raw_datasets
from ghost_population.data_validator import validate_cleaned_datasets
from ghost_population.field_optimizer import optimize_field_sites
from ghost_population.pipeline import GhostPopulationPipeline


def test_raw_csvs_present_and_unmodified_shape() -> None:
    raw = load_raw_datasets(DATASETS_DIR)
    assert len(raw.tables["sites"]) == 120
    assert len(raw.tables["species"]) == 10
    assert len(raw.tables["reference_occupancy"]) == 2400
    assert len(raw.file_metadata) == 6


def test_cleaning_preserves_missing_effort_without_fake_negatives() -> None:
    raw = load_raw_datasets(DATASETS_DIR)
    cleaned = clean_datasets(raw)
    report = validate_cleaned_datasets(cleaned)

    assert len(cleaned.sites) == 120
    assert len(cleaned.cal_sites) == 60
    assert len(cleaned.blind_sites) == 60
    assert set(cleaned.cal_sites).isdisjoint(set(cleaned.blind_sites))
    assert set(cleaned.cal_sites).union(set(cleaned.blind_sites)) == set(cleaned.sites.keys())

    # Zero-active and missing-active surveys must never become valid negative detections
    invalid_det = [d for d in cleaned.detector_outputs if not d["valid_observation"]]
    assert len(invalid_det) > 0
    for row in invalid_det:
        assert row["reported_detection"] is None

    # BLIND sites must never appear in reference_occupancy
    for (sid, _sp, _w) in cleaned.reference_occupancy:
        assert cleaned.sites[sid]["split"] == "CAL"

    assert report["valid"] is True
    assert report["totals"]["masked_inactive_or_missing_observations"] == len(invalid_det)
    assert report["totals"]["inactive_or_invalid_surveys"] > 0


def test_full_offline_pipeline_predictions_classifications_and_fp_monotonicity() -> None:
    pipe = GhostPopulationPipeline()
    overview = pipe.run_pipeline()

    assert overview["dataset_counts"]["total_sites"] == 120
    assert overview["dataset_counts"]["cal_sites"] == 60
    assert overview["dataset_counts"]["blind_sites"] == 60
    assert overview["headline_metrics"]["cal_auc_roc"] >= 0.90
    assert overview["headline_metrics"]["cal_brier_score"] <= 0.12

    cls_sum = overview["classification_summary"]
    assert cls_sum["total_pairs"] == 1200
    assert cls_sum["POSSIBLE_GHOST_POPULATION"] > 0
    assert cls_sum["POSSIBLE_GENUINE_LOCAL_LOSS"] > 0
    assert cls_sum["STABLE_POPULATION"] > 0

    # Verify W3 pair diagnostics strictly match W3 wave_classifications
    wave_cls = pipe.classification["wave_classifications"]
    for diag in pipe.classification["pair_diagnostics"]:
        w3_cls = wave_cls[(diag["site_id"], diag["species_id"], "W3")]
        assert diag["classification"] == w3_cls["classification"]
        # High-detection multi-detection pairs must not be mislabeled as ghost populations
        if diag["classification"] == "POSSIBLE_GHOST_POPULATION":
            assert diag["observed_detections_w3"] <= 1

    # Verify monotonic FP rate: smooth q_fp <= p across every replicate (no inverted evidence)
    assert pipe.detection is not None
    assert pipe.detection.validation_metrics["fp_validation"]["cv_folds"] >= 2
    for reps in pipe.detection.replicate_details.values():
        for r in reps:
            assert r["q_fp"] <= r["p"] + 1e-9

    occ = pipe.get_occupancy(species_id="SP01", region="NORTH", split="BLIND")
    assert len(occ["species_trajectories"]) == 1
    assert [w["wave"] for w in occ["species_trajectories"][0]["waves"]] == ["W0", "W1", "W2", "W3"]
    for rec in occ["records"]:
        assert rec["split"] == "BLIND"
        assert rec["region"] == "NORTH"
        assert 0.0 <= rec["psi_w3"] <= 1.0
        assert rec["ci_low"] <= rec["psi_w3"] <= rec["ci_high"]

    unc = pipe.get_uncertainty()
    assert len(unc["high_uncertainty_pairs"]) > 0
    assert len(unc["species_uncertainty_summary"]) == 10
    assert {r["region"] for r in unc["regional_uncertainty_summary"]} == {"NORTH", "CENTRAL", "SOUTH"}


def test_milp_optimizer_constraints_infeasibility_and_guards() -> None:
    pipe = GhostPopulationPipeline()
    pipe.ensure_initialized()
    sites = pipe.prioritization["site_priorities"]

    opt = optimize_field_sites(sites, budget=30.0, min_per_region=2, site_scope="blind")
    assert opt["status"] == "optimal"
    assert opt["total_cost"] <= 30.0
    assert opt["regional_counts"]["NORTH"] >= 2
    assert opt["regional_counts"]["CENTRAL"] >= 2
    assert opt["regional_counts"]["SOUTH"] >= 2
    assert opt["constraints_satisfied"]["all_satisfied"] is True
    ids = [s["site_id"] for s in opt["selected_sites"]]
    assert len(ids) == len(set(ids))
    assert all(s["split"] == "BLIND" for s in opt["selected_sites"])

    infeasible = optimize_field_sites(sites, budget=2.0, min_per_region=2, site_scope="blind")
    assert infeasible["status"] == "infeasible"
    assert infeasible["constraints_satisfied"]["all_satisfied"] is False

    # Input validation guards
    with pytest.raises(ValueError):
        optimize_field_sites(sites, budget=float("nan"), min_per_region=2, site_scope="blind")
    with pytest.raises(ValueError):
        optimize_field_sites(sites, budget=30.0, min_per_region=-1, site_scope="blind")
    with pytest.raises(ValueError):
        optimize_field_sites(sites, budget=30.0, min_per_region=2, site_scope="invalid")


def test_ghost_api_endpoints_validation_and_existing_canopy_health(client: TestClient) -> None:
    # Existing Canopy AI endpoints remain intact
    health = client.get("/health")
    assert health.status_code == 200

    dash = client.get("/dashboard/summary")
    assert dash.status_code == 200
    assert "total_observations" in dash.json()

    # All 10 Ghost Population endpoints
    r_imp = client.post("/ghost/import")
    assert r_imp.status_code == 200
    assert r_imp.json()["summary"]["sites_total"] == 120

    r_run = client.post("/ghost/run-analysis", json={"budget": 30.0, "min_per_region": 2, "site_scope": "blind"})
    assert r_run.status_code == 200
    assert r_run.json()["dataset_counts"]["total_sites"] == 120

    assert client.get("/ghost/overview").status_code == 200
    assert client.get("/ghost/occupancy", params={"region": "NORTH", "split": "BLIND"}).status_code == 200
    assert client.get("/ghost/trends", params={"region": "CENTRAL"}).status_code == 200
    assert client.get("/ghost/alerts", params={"classification": "POSSIBLE_GHOST_POPULATION"}).status_code == 200
    assert client.get("/ghost/uncertainty").status_code == 200
    assert client.get("/ghost/validation").status_code == 200

    r_opt = client.post("/ghost/optimize-sites", json={"budget": 24.0, "min_per_region": 2, "site_scope": "blind"})
    assert r_opt.status_code == 200
    assert r_opt.json()["total_cost"] <= 24.0
    assert r_opt.json()["constraints_satisfied"]["all_satisfied"] is True

    # Reset back to default 30-unit plan cleanly
    r_opt_30 = client.post("/ghost/optimize-sites", json={"budget": 30.0, "min_per_region": 2, "site_scope": "blind"})
    assert r_opt_30.status_code == 200
    assert r_opt_30.json()["total_cost"] <= 30.0

    r_field = client.get("/ghost/field-results")
    assert r_field.status_code == 200
    assert len(r_field.json()["sites"]) == 120

    # Strict HTTP 422 / 400 validation guards
    assert client.get("/ghost/occupancy", params={"wave": "W9"}).status_code == 422
    assert (
        client.post(
            "/ghost/optimize-sites",
            json={"budget": 30, "weights": {"occupancy_uncertainty": 0, "genuine_local_loss_prob": 0, "conservation_weight": 0, "habitat_degradation": 0, "detection_reliability_deficit": 0}},
        ).status_code
        == 422
    )
    assert client.post("/ghost/import", files={"sites": ("empty.csv", b"\xef\xbb\xbf", "text/csv")}).status_code == 400


def test_source_datasets_remain_untouched_hash_integrity() -> None:
    raw = load_raw_datasets(DATASETS_DIR)
    for meta in raw.file_metadata.values():
        actual = hashlib.sha256(Path(meta["path"]).read_bytes()).hexdigest()
        assert actual == meta["sha256"]
