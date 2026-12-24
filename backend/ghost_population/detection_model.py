"""Logistic detection probability model accounting for effort, modality, environment & false positives."""

from __future__ import annotations

import math
from collections import defaultdict
from dataclasses import dataclass
from typing import Any

import numpy as np
from . import WAVES
from .data_cleaner import CleanedDatasetBundle
from .ml_utils import (
    L2_MIN_C,
    NumpyLogisticRegression as LogisticRegression,
    NumpyStandardScaler as StandardScaler,
    brier_score_loss_np as brier_score_loss,
    log_loss_np as log_loss,
    roc_auc_score_np as roc_auc_score,
    site_group_kfold_indices,
)


def smooth_effective_fp(p_arr: np.ndarray | float, q_raw_arr: np.ndarray | float) -> np.ndarray | float:
    """Monotonically bound false-positive probability below 0.72 * p_r so detections never invert evidence."""
    p_c = np.clip(p_arr, 1e-4, 1.0 - 1e-4)
    q_c = np.clip(q_raw_arr, 1e-4, 1.0 - 1e-4)
    # Soft minimum smoothly transitions q_raw -> p_c * 0.72 without a cliff at any threshold
    cap = p_c * 0.72
    return np.clip(np.minimum(q_c, cap), 1e-4, 1.0 - 1e-4)


def _clip_prob(p: np.ndarray | float, eps: float = 1e-4) -> np.ndarray | float:
    return np.clip(p, eps, 1.0 - eps)


def _sigmoid(z: np.ndarray) -> np.ndarray:
    z = np.clip(z, -30.0, 30.0)
    return 1.0 / (1.0 + np.exp(-z))


def _fit_logistic_with_cov(
    X: np.ndarray,
    y: np.ndarray,
    c_reg: float = 1.0,
) -> tuple[StandardScaler, LogisticRegression, np.ndarray]:
    """Fit scaled L2 LogisticRegression and compute Laplace covariance matrix in scaled+intercept space."""
    scaler = StandardScaler()
    Xs = scaler.fit_transform(X)
    clf = LogisticRegression(C=c_reg, max_iter=1000, solver="lbfgs")
    clf.fit(Xs, y)

    # Design matrix with leading intercept column for Fisher Information covariance
    X_aug = np.column_stack([np.ones(len(Xs)), Xs])
    p = _clip_prob(clf.predict_proba(Xs)[:, 1], 1e-5)
    w = p * (1.0 - p)
    reg_diag = np.full(X_aug.shape[1], 1.0 / max(c_reg, L2_MIN_C))
    reg_diag[0] = 1e-4
    hessian = (X_aug * w[:, None]).T @ X_aug + np.diag(reg_diag)
    cov = np.linalg.pinv(hessian)
    return scaler, clf, cov


def _predict_with_ci(
    X: np.ndarray,
    scaler: StandardScaler,
    clf: LogisticRegression,
    cov: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Return (prob, low_95, high_95, logit_std)."""
    Xs = scaler.transform(X)
    X_aug = np.column_stack([np.ones(len(Xs)), Xs])
    logits = float(clf.intercept_[0]) + Xs @ clf.coef_[0]
    var_logit = np.einsum("ij,jk,ik->i", X_aug, cov, X_aug)
    std_logit = np.sqrt(np.maximum(var_logit, 1e-8))
    p = _sigmoid(logits)
    low = _sigmoid(logits - 1.96 * std_logit)
    high = _sigmoid(logits + 1.96 * std_logit)
    return p, low, high, std_logit


def build_survey_species_features(
    cleaned: CleanedDatasetBundle,
    species_order: list[str],
    rows: list[dict[str, Any]],
) -> tuple[np.ndarray, list[str]]:
    """Construct reproducible design matrix for replicate detection probability."""
    sp_index = {sp: idx for idx, sp in enumerate(species_order)}
    feature_names = [
        "log1p_active_minutes",
        "active_to_scheduled_ratio",
        "is_audio_modality",
        "species_modality_suitability",
        "noise_effective",
        "obstruction_effective",
        "rain_index",
        "firmware_f2",
        "firmware_f2_x_audio",
        "tod_dawn",
        "tod_night",
    ] + [f"species_{sp}" for sp in species_order[1:]]

    mat = np.zeros((len(rows), len(feature_names)), dtype=np.float64)
    for i, det in enumerate(rows):
        surv = cleaned.surveys[det["survey_id"]]
        sp = cleaned.species[det["species_id"]]
        act = float(surv["active_minutes"] or 0.0)
        sched = max(1.0, float(surv["scheduled_minutes"] or 60.0))
        is_audio = 1.0 if surv["modality"] == "audio" else 0.0
        is_cam = 1.0 - is_audio
        suit = float(sp["audio_suitability"] if is_audio else sp["camera_suitability"])
        noise = float(surv["noise_index"])
        obstr = float(surv["obstruction_index"])
        rain = float(surv["rain_index"])
        fw_f2 = 1.0 if surv["firmware"] == "F2" else 0.0
        tod = surv["time_of_day"]

        mat[i, 0] = math.log1p(max(0.0, act))
        mat[i, 1] = min(1.0, max(0.0, act / sched))
        mat[i, 2] = is_audio
        mat[i, 3] = suit
        mat[i, 4] = noise * (1.0 if is_audio else 0.35)
        mat[i, 5] = obstr * (1.0 if is_cam else 0.25)
        mat[i, 6] = rain
        mat[i, 7] = fw_f2
        mat[i, 8] = fw_f2 * is_audio
        mat[i, 9] = 1.0 if tod == "dawn" else 0.0
        mat[i, 10] = 1.0 if tod == "night" else 0.0

        sp_pos = sp_index[det["species_id"]]
        if sp_pos > 0:
            mat[i, 10 + sp_pos] = 1.0

    return mat, feature_names


@dataclass
class DetectionModelArtifacts:
    """Trained detection probability & false-positive artifacts plus aggregated site-species-wave summaries."""

    feature_names: list[str]
    tp_coefficients: dict[str, float]
    fp_base_rate: float
    validation_metrics: dict[str, Any]
    # Keyed by (site_id, species_id, wave)
    cell_summaries: dict[tuple[str, str, str], dict[str, Any]]
    # Parameter covariance arrays for downstream MC uncertainty propagation
    tp_scaler: StandardScaler
    tp_clf: LogisticRegression
    tp_cov: np.ndarray
    fp_scaler: StandardScaler | None
    fp_clf: LogisticRegression | None
    fp_cov: np.ndarray | None
    # Replicate predictions keyed by (site_id, species_id, wave) -> list of replicate dicts
    replicate_details: dict[tuple[str, str, str], list[dict[str, Any]]]


def fit_and_predict_detection_model(
    cleaned: CleanedDatasetBundle,
    allowed_cal_sites: set[str] | None = None,
) -> DetectionModelArtifacts:
    """Fit detection probability model strictly on labelled CAL occupied records (no BLIND leakage)."""
    species_order = sorted(cleaned.species.keys())
    train_sites = allowed_cal_sites if allowed_cal_sites is not None else set(cleaned.cal_sites)

    # Strictly filter training rows to permitted CAL sites AND valid active observations
    cal_tp_rows: list[dict[str, Any]] = []
    cal_tp_y: list[int] = []
    cal_tp_groups: list[str] = []

    cal_fp_rows: list[dict[str, Any]] = []
    cal_fp_y: list[int] = []
    cal_fp_groups: list[str] = []

    valid_all_rows: list[dict[str, Any]] = []
    all_surveys_by_cell: dict[tuple[str, str, str], list[dict[str, Any]]] = defaultdict(list)

    for det in cleaned.detector_outputs:
        key = (det["site_id"], det["species_id"], det["wave"])
        all_surveys_by_cell[key].append(det)
        if not det["valid_observation"]:
            continue
        valid_all_rows.append(det)
        if det["site_id"] in train_sites and key in cleaned.reference_occupancy:
            occ = cleaned.reference_occupancy[key]
            y_val = int(det["reported_detection"])
            if occ == 1:
                cal_tp_rows.append(det)
                cal_tp_y.append(y_val)
                cal_tp_groups.append(det["site_id"])
            else:
                cal_fp_rows.append(det)
                cal_fp_y.append(y_val)
                cal_fp_groups.append(det["site_id"])

    if len(cal_tp_rows) < 20 or len(set(cal_tp_y)) < 2:
        raise ValueError("Insufficient valid CAL occupied observations to fit detection model.")

    X_tp, feature_names = build_survey_species_features(cleaned, species_order, cal_tp_rows)
    y_tp = np.asarray(cal_tp_y, dtype=np.int32)
    tp_scaler, tp_clf, tp_cov = _fit_logistic_with_cov(X_tp, y_tp, c_reg=1.0)

    site_regions = {sid: info["region"] for sid, info in cleaned.sites.items()}

    # False-positive model q_fp = P(Y=1 | Z=0) calibrated & validated on CAL unoccupied surveys
    fp_base_rate = float(np.mean(cal_fp_y)) if cal_fp_y else 0.02
    fp_scaler: StandardScaler | None = None
    fp_clf: LogisticRegression | None = None
    fp_cov: np.ndarray | None = None
    fp_oof_metrics: dict[str, Any] = {"cv_folds": 0, "oof_auc_roc": None, "oof_brier_score": None, "oof_log_loss": None}

    if len(cal_fp_rows) >= 20 and len(set(cal_fp_y)) == 2:
        X_fp, _ = build_survey_species_features(cleaned, species_order, cal_fp_rows)
        y_fp = np.asarray(cal_fp_y, dtype=np.int32)
        fp_scaler, fp_clf, fp_cov = _fit_logistic_with_cov(X_fp, y_fp, c_reg=0.5)

        n_fp_sites = len(set(cal_fp_groups))
        n_fp_splits = min(5, n_fp_sites)
        if n_fp_splits >= 2:
            fp_oof_preds = np.zeros(len(y_fp), dtype=np.float64)
            for tr_idx, va_idx in site_group_kfold_indices(cal_fp_groups, n_splits=n_fp_splits, region_by_group=site_regions):
                sc_f = StandardScaler()
                m_f = LogisticRegression(C=0.5, max_iter=1000)
                m_f.fit(sc_f.fit_transform(X_fp[tr_idx]), y_fp[tr_idx])
                fp_oof_preds[va_idx] = _clip_prob(m_f.predict_proba(sc_f.transform(X_fp[va_idx]))[:, 1])
            fp_oof_metrics = {
                "cv_folds": int(n_fp_splits),
                "oof_auc_roc": round(float(roc_auc_score(y_fp, fp_oof_preds)), 4),
                "oof_brier_score": round(float(brier_score_loss(y_fp, fp_oof_preds)), 4),
                "oof_log_loss": round(float(log_loss(y_fp, fp_oof_preds)), 4),
            }

    # 5-fold region-stratified GroupKFold (by site_id) on CAL occupied surveys
    n_unique_sites = len(set(cal_tp_groups))
    n_splits = min(5, n_unique_sites)
    oof_preds = np.zeros(len(y_tp), dtype=np.float64)
    cv_fallback_warning = False
    if n_splits >= 2:
        for tr_idx, va_idx in site_group_kfold_indices(cal_tp_groups, n_splits=n_splits, region_by_group=site_regions):
            sc = StandardScaler()
            X_tr = sc.fit_transform(X_tp[tr_idx])
            m = LogisticRegression(C=1.0, max_iter=1000)
            m.fit(X_tr, y_tp[tr_idx])
            oof_preds[va_idx] = _clip_prob(m.predict_proba(sc.transform(X_tp[va_idx]))[:, 1])
    else:
        cv_fallback_warning = True
        oof_preds, _, _, _ = _predict_with_ci(X_tp, tp_scaler, tp_clf, tp_cov)

    val_metrics = {
        "n_cal_occupied_surveys": int(len(y_tp)),
        "n_cal_unoccupied_surveys": int(len(cal_fp_y)),
        "cal_positive_rate_when_occupied": round(float(np.mean(y_tp)), 4),
        "cal_false_positive_rate_when_absent": round(fp_base_rate, 4),
        "cv_folds": int(n_splits),
        "cv_fallback_in_sample": cv_fallback_warning,
        "oof_auc_roc": round(float(roc_auc_score(y_tp, oof_preds)), 4),
        "oof_brier_score": round(float(brier_score_loss(y_tp, oof_preds)), 4),
        "oof_log_loss": round(float(log_loss(y_tp, oof_preds)), 4),
        "fp_validation": fp_oof_metrics,
    }

    # Predict detection probability for every valid survey-species row (CAL & BLIND covariates only)
    X_valid, _ = build_survey_species_features(cleaned, species_order, valid_all_rows)
    p_valid, p_low_valid, p_high_valid, p_logit_std = _predict_with_ci(X_valid, tp_scaler, tp_clf, tp_cov)
    if fp_scaler is not None and fp_clf is not None:
        q_fp_valid = _clip_prob(fp_clf.predict_proba(fp_scaler.transform(X_valid))[:, 1], 1e-4)
    else:
        q_fp_valid = np.full(len(valid_all_rows), max(1e-4, fp_base_rate))

    rep_by_cell: dict[tuple[str, str, str], list[dict[str, Any]]] = defaultdict(list)
    for i, det in enumerate(valid_all_rows):
        surv = cleaned.surveys[det["survey_id"]]
        key = (det["site_id"], det["species_id"], det["wave"])
        rep_by_cell[key].append(
            {
                "survey_id": det["survey_id"],
                "modality": surv["modality"],
                "active_minutes": float(surv["active_minutes"]),
                "reported_detection": int(det["reported_detection"]),
                "model_score": det["model_score"],
                "p": float(p_valid[i]),
                "p_low": float(p_low_valid[i]),
                "p_high": float(p_high_valid[i]),
                "p_logit_std": float(p_logit_std[i]),
                "features_raw": X_valid[i].tolist(),
                "q_fp_raw": float(q_fp_valid[i]),
                "q_fp": float(smooth_effective_fp(float(p_valid[i]), float(q_fp_valid[i]))),
            }
        )

    # Aggregate into per-(site, species, wave) detection summaries & exact Bernoulli likelihoods
    cell_summaries: dict[tuple[str, str, str], dict[str, Any]] = {}
    for sid in cleaned.sites:
        for spid in species_order:
            for wave in WAVES:
                key = (sid, spid, wave)
                all_rows_cell = all_surveys_by_cell.get(key, [])
                reps = rep_by_cell.get(key, [])
                total_minutes = sum(
                    float(cleaned.surveys[r["survey_id"]]["active_minutes"] or 0.0)
                    for r in all_rows_cell
                    if cleaned.surveys[r["survey_id"]]["effort_valid"]
                )

                if not reps:
                    # Zero valid active surveys -> uninformative likelihood (logL1 = logL0 = 0), p_effective = 0
                    cell_summaries[key] = {
                        "site_id": sid,
                        "species_id": spid,
                        "wave": wave,
                        "valid_surveys": 0,
                        "total_surveys": len(all_rows_cell),
                        "total_active_minutes": 0.0,
                        "observed_detections": 0,
                        "naive_detected": 0,
                        "p_effective": 0.0,
                        "p_effective_low": 0.0,
                        "p_effective_high": 0.0,
                        "mean_p_survey": 0.0,
                        "mean_q_fp": fp_base_rate,
                        "audio_surveys": 0,
                        "camera_surveys": 0,
                        "log_l1": 0.0,
                        "log_l0": 0.0,
                    }
                    continue

                obs_det = sum(r["reported_detection"] for r in reps)
                prod_miss = 1.0
                prod_miss_low = 1.0
                prod_miss_high = 1.0
                log_l1 = 0.0
                log_l0 = 0.0
                audio_n = 0
                cam_n = 0

                for r in reps:
                    if r["modality"] == "audio":
                        audio_n += 1
                    else:
                        cam_n += 1
                    pr = min(1.0 - 1e-4, max(1e-4, r["p"]))
                    qr = float(smooth_effective_fp(pr, r["q_fp_raw"]))

                    prod_miss *= (1.0 - pr)
                    prod_miss_low *= (1.0 - min(1.0 - 1e-4, max(1e-4, r["p_high"])))
                    prod_miss_high *= (1.0 - min(1.0 - 1e-4, max(1e-4, r["p_low"])))

                    y_obs = r["reported_detection"]
                    log_l1 += math.log(pr) if y_obs == 1 else math.log(1.0 - pr)
                    log_l0 += math.log(qr) if y_obs == 1 else math.log(1.0 - qr)

                p_eff = 1.0 - prod_miss
                p_eff_low = 1.0 - prod_miss_high
                p_eff_high = 1.0 - prod_miss_low

                cell_summaries[key] = {
                    "site_id": sid,
                    "species_id": spid,
                    "wave": wave,
                    "valid_surveys": len(reps),
                    "total_surveys": len(all_rows_cell),
                    "total_active_minutes": round(total_minutes, 1),
                    "observed_detections": int(obs_det),
                    "naive_detected": 1 if obs_det > 0 else 0,
                    "p_effective": round(float(p_eff), 4),
                    "p_effective_low": round(float(p_eff_low), 4),
                    "p_effective_high": round(float(p_eff_high), 4),
                    "mean_p_survey": round(float(sum(r["p"] for r in reps) / len(reps)), 4),
                    "mean_q_fp": round(float(sum(r["q_fp"] for r in reps) / len(reps)), 4),
                    "mean_q_fp_raw": round(float(sum(r["q_fp_raw"] for r in reps) / len(reps)), 4),
                    "audio_surveys": audio_n,
                    "camera_surveys": cam_n,
                    "log_l1": float(log_l1),
                    "log_l0": float(log_l0),
                }

    tp_coefs = {"intercept": round(float(tp_clf.intercept_[0]), 4)}
    for name, c in zip(feature_names, tp_clf.coef_[0]):
        tp_coefs[name] = round(float(c), 4)

    return DetectionModelArtifacts(
        feature_names=feature_names,
        tp_coefficients=tp_coefs,
        fp_base_rate=round(fp_base_rate, 4),
        validation_metrics=val_metrics,
        cell_summaries=cell_summaries,
        tp_scaler=tp_scaler,
        tp_clf=tp_clf,
        tp_cov=tp_cov,
        fp_scaler=fp_scaler,
        fp_clf=fp_clf,
        fp_cov=fp_cov,
        replicate_details=dict(rep_by_cell),
    )
