"""Dynamic multi-season species occupancy model across waves W0..W3 using HMM forward-backward."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import numpy as np
from . import WAVES
from .data_cleaner import CleanedDatasetBundle
from .detection_model import (
    DetectionModelArtifacts,
    _clip_prob,
    _fit_logistic_with_cov,
    _sigmoid,
    fit_and_predict_detection_model,
    smooth_effective_fp,
)
from .ml_utils import (
    brier_score_loss_np as brier_score_loss,
    log_loss_np as log_loss,
    roc_auc_score_np as roc_auc_score,
    site_group_kfold_indices,
)


def _build_initial_features(
    cleaned: CleanedDatasetBundle,
    pairs: list[tuple[str, str]],
    species_order: list[str],
) -> tuple[np.ndarray, list[str]]:
    sp_index = {sp: idx for idx, sp in enumerate(species_order)}
    names = [
        "canopy_fraction",
        "fragmentation",
        "disturbance_index",
        "water_availability",
        "elevation_scaled",
        "initial_isolation",
        "region_north",
        "region_south",
    ] + [f"species_{sp}" for sp in species_order[1:]]

    X = np.zeros((len(pairs), len(names)), dtype=np.float64)
    for i, (sid, spid) in enumerate(pairs):
        site = cleaned.sites[sid]
        hab0 = cleaned.habitat_by_wave[(sid, "W0")]
        X[i, 0] = float(hab0["canopy_fraction"])
        X[i, 1] = float(hab0["fragmentation"])
        X[i, 2] = float(hab0["disturbance_index"])
        X[i, 3] = float(hab0["water_availability"])
        X[i, 4] = float(site["elevation_m"]) / 2000.0
        X[i, 5] = float(site["initial_isolation"])
        X[i, 6] = 1.0 if site["region"] == "NORTH" else 0.0
        X[i, 7] = 1.0 if site["region"] == "SOUTH" else 0.0
        sp_pos = sp_index[spid]
        if sp_pos > 0:
            X[i, 7 + sp_pos] = 1.0
    return X, names


def _build_transition_features(
    cleaned: CleanedDatasetBundle,
    triples: list[tuple[str, str, int]],
    species_order: list[str],
) -> tuple[np.ndarray, list[str]]:
    """Features for dynamic step t -> t+1 using habitat at t+1, deltas, elevation, isolation & species."""
    sp_index = {sp: idx for idx, sp in enumerate(species_order)}
    names = [
        "canopy_next",
        "fragmentation_next",
        "disturbance_next",
        "water_next",
        "delta_canopy",
        "delta_fragmentation",
        "delta_disturbance",
        "elevation_scaled",
        "initial_isolation",
        "region_north",
        "region_south",
    ] + [f"species_{sp}" for sp in species_order[1:]]

    X = np.zeros((len(triples), len(names)), dtype=np.float64)
    for i, (sid, spid, t_idx) in enumerate(triples):
        w_cur = WAVES[t_idx]
        w_nxt = WAVES[t_idx + 1]
        site = cleaned.sites[sid]
        h_cur = cleaned.habitat_by_wave[(sid, w_cur)]
        h_nxt = cleaned.habitat_by_wave[(sid, w_nxt)]

        X[i, 0] = float(h_nxt["canopy_fraction"])
        X[i, 1] = float(h_nxt["fragmentation"])
        X[i, 2] = float(h_nxt["disturbance_index"])
        X[i, 3] = float(h_nxt["water_availability"])
        X[i, 4] = float(h_nxt["canopy_fraction"]) - float(h_cur["canopy_fraction"])
        X[i, 5] = float(h_nxt["fragmentation"]) - float(h_cur["fragmentation"])
        X[i, 6] = float(h_nxt["disturbance_index"]) - float(h_cur["disturbance_index"])
        X[i, 7] = float(site["elevation_m"]) / 2000.0
        X[i, 8] = float(site["initial_isolation"])
        X[i, 9] = 1.0 if site["region"] == "NORTH" else 0.0
        X[i, 10] = 1.0 if site["region"] == "SOUTH" else 0.0
        sp_pos = sp_index[spid]
        if sp_pos > 0:
            X[i, 10 + sp_pos] = 1.0
    return X, names


def _hmm_forward_backward(
    psi0: np.ndarray,
    eps: np.ndarray,
    gam: np.ndarray,
    log_l0: np.ndarray,
    log_l1: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    """Vectorized 4-wave dynamic occupancy HMM forward-backward smoother.

    psi0: (N,), eps: (N, 3), gam: (N, 3), log_l0: (N, 4), log_l1: (N, 4)
    Returns (posterior_psi: (N, 4), prior_eco_psi: (N, 4))
    """
    n = len(psi0)
    # Likelihood ratios scaled safely against underflow
    max_ll = np.maximum(log_l0, log_l1)
    l0 = np.exp(log_l0 - max_ll)
    l1 = np.exp(log_l1 - max_ll)

    # Pure ecological expectation psi(t+1) = psi(t)*(1-eps) + (1-psi(t))*gam
    eco_psi = np.zeros((n, 4), dtype=np.float64)
    eco_psi[:, 0] = psi0
    for t in range(3):
        eco_psi[:, t + 1] = eco_psi[:, t] * (1.0 - eps[:, t]) + (1.0 - eco_psi[:, t]) * gam[:, t]

    # Forward filter alpha[n, t, state] where state 0 = absent, 1 = occupied
    alpha = np.zeros((n, 4, 2), dtype=np.float64)
    alpha[:, 0, 0] = (1.0 - psi0) * l0[:, 0]
    alpha[:, 0, 1] = psi0 * l1[:, 0]
    norm0 = np.maximum(alpha[:, 0, 0] + alpha[:, 0, 1], 1e-12)
    alpha[:, 0, :] /= norm0[:, None]

    for t in range(3):
        p0_pred = alpha[:, t, 0] * (1.0 - gam[:, t]) + alpha[:, t, 1] * eps[:, t]
        p1_pred = alpha[:, t, 0] * gam[:, t] + alpha[:, t, 1] * (1.0 - eps[:, t])
        alpha[:, t + 1, 0] = p0_pred * l0[:, t + 1]
        alpha[:, t + 1, 1] = p1_pred * l1[:, t + 1]
        norm = np.maximum(alpha[:, t + 1, 0] + alpha[:, t + 1, 1], 1e-12)
        alpha[:, t + 1, :] /= norm[:, None]

    # Backward pass beta[n, t, state]
    beta = np.ones((n, 4, 2), dtype=np.float64)
    for t in range(2, -1, -1):
        b0 = beta[:, t + 1, 0] * l0[:, t + 1]
        b1 = beta[:, t + 1, 1] * l1[:, t + 1]
        new_b0 = (1.0 - gam[:, t]) * b0 + gam[:, t] * b1
        new_b1 = eps[:, t] * b0 + (1.0 - eps[:, t]) * b1
        norm = np.maximum(new_b0 + new_b1, 1e-12)
        beta[:, t, 0] = new_b0 / norm
        beta[:, t, 1] = new_b1 / norm

    post_num = alpha[:, :, 1] * beta[:, :, 1]
    post_den = np.maximum(post_num + alpha[:, :, 0] * beta[:, :, 0], 1e-12)
    posterior_psi = post_num / post_den
    return posterior_psi, eco_psi


@dataclass
class DynamicOccupancyResult:
    """Complete dynamic occupancy model estimates, uncertainty intervals, and CAL CV metrics."""

    predictions: dict[tuple[str, str, str], dict[str, Any]]
    pair_trajectories: dict[tuple[str, str], dict[str, Any]]
    validation_metrics: dict[str, Any]
    model_parameters: dict[str, Any]


def _fit_ecological_submodels(
    cleaned: CleanedDatasetBundle,
    train_sites: set[str],
    species_order: list[str],
) -> dict[str, Any]:
    """Fit initial occupancy, extinction, and colonization logistic models strictly on CAL training sites."""
    cal_sorted = sorted(s for s in train_sites if s in set(cleaned.cal_sites))

    # 1) Initial occupancy at W0
    init_pairs = [(sid, spid) for sid in cal_sorted for spid in species_order if (sid, spid, "W0") in cleaned.reference_occupancy]
    y_init = np.asarray([cleaned.reference_occupancy[(sid, spid, "W0")] for sid, spid in init_pairs], dtype=np.int32)
    X_init, init_names = _build_initial_features(cleaned, init_pairs, species_order)
    if len(y_init) < 10 or len(set(y_init.tolist())) < 2:
        raise ValueError("Insufficient CAL W0 variance/samples to fit initial occupancy model.")
    sc_init, clf_init, cov_init = _fit_logistic_with_cov(X_init, y_init, c_reg=1.0)

    # 2) Transitions t -> t+1
    ext_triples: list[tuple[str, str, int]] = []
    ext_y: list[int] = []
    col_triples: list[tuple[str, str, int]] = []
    col_y: list[int] = []

    for sid in cal_sorted:
        for spid in species_order:
            for t_idx in range(3):
                k_cur = (sid, spid, WAVES[t_idx])
                k_nxt = (sid, spid, WAVES[t_idx + 1])
                if k_cur not in cleaned.reference_occupancy or k_nxt not in cleaned.reference_occupancy:
                    continue
                z_cur = cleaned.reference_occupancy[k_cur]
                z_nxt = cleaned.reference_occupancy[k_nxt]
                if z_cur == 1:
                    ext_triples.append((sid, spid, t_idx))
                    ext_y.append(1 if z_nxt == 0 else 0)
                else:
                    col_triples.append((sid, spid, t_idx))
                    col_y.append(1 if z_nxt == 1 else 0)

    if len(ext_y) < 10 or len(set(ext_y)) < 2 or len(col_y) < 10 or len(set(col_y)) < 2:
        raise ValueError("Insufficient CAL transition events to fit extinction/colonization dynamics.")
    X_ext, trans_names = _build_transition_features(cleaned, ext_triples, species_order)
    y_ext = np.asarray(ext_y, dtype=np.int32)
    sc_ext, clf_ext, cov_ext = _fit_logistic_with_cov(X_ext, y_ext, c_reg=0.8)

    X_col, _ = _build_transition_features(cleaned, col_triples, species_order)
    y_col = np.asarray(col_y, dtype=np.int32)
    sc_col, clf_col, cov_col = _fit_logistic_with_cov(X_col, y_col, c_reg=0.8)

    return {
        "init": (sc_init, clf_init, cov_init, init_names),
        "ext": (sc_ext, clf_ext, cov_ext, trans_names),
        "col": (sc_col, clf_col, cov_col, trans_names),
    }


def _evaluate_hmm_on_sites(
    cleaned: CleanedDatasetBundle,
    target_sites: list[str],
    species_order: list[str],
    eco_models: dict[str, Any],
    det_artifacts: DetectionModelArtifacts,
    n_mc_draws: int = 200,
    seed: int = 42,
) -> dict[str, Any]:
    """Run HMM forward-backward + parametric parameter-bootstrap CIs on target_sites without labels."""
    pairs = [(sid, spid) for sid in target_sites for spid in species_order]
    n_pairs = len(pairs)

    X_init_raw, _ = _build_initial_features(cleaned, pairs, species_order)
    triples = [(sid, spid, t_idx) for sid, spid in pairs for t_idx in range(3)]
    X_trans_raw, _ = _build_transition_features(cleaned, triples, species_order)

    sc_init, clf_init, cov_init, _ = eco_models["init"]
    sc_ext, clf_ext, cov_ext, _ = eco_models["ext"]
    sc_col, clf_col, cov_col, _ = eco_models["col"]

    Xs_init = sc_init.transform(X_init_raw)
    Xs_ext = sc_ext.transform(X_trans_raw)
    Xs_col = sc_col.transform(X_trans_raw)

    psi0_mean = _sigmoid(float(clf_init.intercept_[0]) + Xs_init @ clf_init.coef_[0])
    eps_mean = _sigmoid(float(clf_ext.intercept_[0]) + Xs_ext @ clf_ext.coef_[0]).reshape(n_pairs, 3)
    gam_mean = _sigmoid(float(clf_col.intercept_[0]) + Xs_col @ clf_col.coef_[0]).reshape(n_pairs, 3)

    log_l0 = np.zeros((n_pairs, 4), dtype=np.float64)
    log_l1 = np.zeros((n_pairs, 4), dtype=np.float64)
    for i, (sid, spid) in enumerate(pairs):
        for w_idx, w in enumerate(WAVES):
            cs = det_artifacts.cell_summaries[(sid, spid, w)]
            log_l0[i, w_idx] = cs["log_l0"]
            log_l1[i, w_idx] = cs["log_l1"]

    psi_mean, eco_mean = _hmm_forward_backward(psi0_mean, eps_mean, gam_mean, log_l0, log_l1)

    # Parametric MC uncertainty propagation across detection + occupancy parameter covariances
    rng = np.random.default_rng(seed)
    X_init_aug = np.column_stack([np.ones(n_pairs), Xs_init])
    X_ext_aug = np.column_stack([np.ones(len(Xs_ext)), Xs_ext])
    X_col_aug = np.column_stack([np.ones(len(Xs_col)), Xs_col])

    theta_init = np.concatenate([[float(clf_init.intercept_[0])], clf_init.coef_[0]])
    theta_ext = np.concatenate([[float(clf_ext.intercept_[0])], clf_ext.coef_[0]])
    theta_col = np.concatenate([[float(clf_col.intercept_[0])], clf_col.coef_[0]])

    # Vectorize valid replicate matrix across target pairs for detection parameter perturbation
    valid_reps = []
    rep_pair_idx = []
    rep_wave_idx = []
    for i, (sid, spid) in enumerate(pairs):
        for w_idx, w in enumerate(WAVES):
            for r in det_artifacts.replicate_details.get((sid, spid, w), []):
                valid_reps.append(r)
                rep_pair_idx.append(i)
                rep_wave_idx.append(w_idx)

    mc_psis = np.zeros((n_mc_draws, n_pairs, 4), dtype=np.float64)
    if n_mc_draws > 0:
        draw_init = rng.multivariate_normal(theta_init, cov_init, size=n_mc_draws)
        draw_ext = rng.multivariate_normal(theta_ext, cov_ext, size=n_mc_draws)
        draw_col = rng.multivariate_normal(theta_col, cov_col, size=n_mc_draws)

        rep_y = np.asarray([r["reported_detection"] for r in valid_reps], dtype=np.float64)
        X_rep_raw = np.asarray([r["features_raw"] for r in valid_reps], dtype=np.float64)

        # Shared joint parameter draws for detection model (theta_tp ~ N(theta_hat, tp_cov))
        Xs_rep_tp = det_artifacts.tp_scaler.transform(X_rep_raw)
        X_rep_tp_aug = np.column_stack([np.ones(len(Xs_rep_tp)), Xs_rep_tp])
        theta_tp = np.concatenate([[float(det_artifacts.tp_clf.intercept_[0])], det_artifacts.tp_clf.coef_[0]])
        draw_tp = rng.multivariate_normal(theta_tp, det_artifacts.tp_cov, size=n_mc_draws)

        if det_artifacts.fp_clf is not None and det_artifacts.fp_scaler is not None and det_artifacts.fp_cov is not None:
            Xs_rep_fp = det_artifacts.fp_scaler.transform(X_rep_raw)
            X_rep_fp_aug = np.column_stack([np.ones(len(Xs_rep_fp)), Xs_rep_fp])
            theta_fp = np.concatenate([[float(det_artifacts.fp_clf.intercept_[0])], det_artifacts.fp_clf.coef_[0]])
            draw_fp = rng.multivariate_normal(theta_fp, det_artifacts.fp_cov, size=n_mc_draws)
        else:
            X_rep_fp_aug = None
            draw_fp = None
            fixed_q_raw = np.asarray([r["q_fp_raw"] for r in valid_reps], dtype=np.float64)

        for k in range(n_mc_draws):
            p0_k = _sigmoid(X_init_aug @ draw_init[k])
            ep_k = _sigmoid(X_ext_aug @ draw_ext[k]).reshape(n_pairs, 3)
            gm_k = _sigmoid(X_col_aug @ draw_col[k]).reshape(n_pairs, 3)

            # Joint replicate predictions preserving cross-replicate & cross-wave parameter correlation
            p_k_rep = _clip_prob(_sigmoid(X_rep_tp_aug @ draw_tp[k]), 1e-4)
            q_k_raw = _clip_prob(_sigmoid(X_rep_fp_aug @ draw_fp[k]), 1e-4) if draw_fp is not None and X_rep_fp_aug is not None else fixed_q_raw
            q_k_rep = smooth_effective_fp(p_k_rep, q_k_raw)

            rep_log_l1_k = np.where(rep_y == 1.0, np.log(p_k_rep), np.log(1.0 - p_k_rep))
            rep_log_l0_k = np.where(rep_y == 1.0, np.log(q_k_rep), np.log(1.0 - q_k_rep))

            ll1_k = np.zeros((n_pairs, 4), dtype=np.float64)
            ll0_k = np.zeros((n_pairs, 4), dtype=np.float64)
            np.add.at(ll1_k, (rep_pair_idx, rep_wave_idx), rep_log_l1_k)
            np.add.at(ll0_k, (rep_pair_idx, rep_wave_idx), rep_log_l0_k)

            post_k, _ = _hmm_forward_backward(p0_k, ep_k, gm_k, ll0_k, ll1_k)
            mc_psis[k] = post_k

    return {
        "pairs": pairs,
        "psi_mean": psi_mean,
        "eco_mean": eco_mean,
        "eps_mean": eps_mean,
        "gam_mean": gam_mean,
        "mc_psis": mc_psis,
    }


def run_dynamic_occupancy_model(
    cleaned: CleanedDatasetBundle,
    det_artifacts: DetectionModelArtifacts,
) -> DynamicOccupancyResult:
    """Fit ecological transitions on CAL, run 5-fold GroupKFold validation, and infer all 120 sites."""
    species_order = sorted(cleaned.species.keys())
    all_sites = sorted(cleaned.sites.keys())

    # 1. Held-out 5-fold spatial GroupKFold on the 60 CAL sites (fit both det & eco inside each fold!)
    cal_sites = sorted(cleaned.cal_sites)
    n_splits = min(5, len(cal_sites))

    cal_y_true_all: list[int] = []
    cal_y_pred_hmm: list[float] = []
    cal_y_pred_eco: list[float] = []
    cal_y_naive: list[int] = []
    cal_waves_all: list[str] = []

    cal_site_arr = np.asarray(cal_sites)
    site_regions = {sid: cleaned.sites[sid]["region"] for sid in cal_sites}

    for tr_idx, va_idx in site_group_kfold_indices(cal_sites, n_splits=n_splits, region_by_group=site_regions):
        tr_sites = set(cal_site_arr[tr_idx].tolist())
        va_sites = cal_site_arr[va_idx].tolist()

        fold_det = fit_and_predict_detection_model(cleaned, allowed_cal_sites=tr_sites)
        fold_eco = _fit_ecological_submodels(cleaned, tr_sites, species_order)
        fold_res = _evaluate_hmm_on_sites(
            cleaned,
            va_sites,
            species_order,
            fold_eco,
            fold_det,
            n_mc_draws=0,
        )

        for i, (sid, spid) in enumerate(fold_res["pairs"]):
            for w_idx, w in enumerate(WAVES):
                k_cell = (sid, spid, w)
                if k_cell not in cleaned.reference_occupancy:
                    continue
                cal_y_true_all.append(cleaned.reference_occupancy[k_cell])
                cal_y_pred_hmm.append(float(fold_res["psi_mean"][i, w_idx]))
                cal_y_pred_eco.append(float(fold_res["eco_mean"][i, w_idx]))
                cal_y_naive.append(fold_det.cell_summaries[k_cell]["naive_detected"])
                cal_waves_all.append(w)

    y_true_arr = np.asarray(cal_y_true_all, dtype=np.int32)
    y_hmm_arr = np.asarray(_clip_prob(cal_y_pred_hmm, 1e-5), dtype=np.float64)
    y_eco_arr = np.asarray(_clip_prob(cal_y_pred_eco, 1e-5), dtype=np.float64)
    y_naive_arr = np.asarray(cal_y_naive, dtype=np.int32)

    # Reliability calibration curve (10 uniform probability bins)
    calibration_bins: list[dict[str, Any]] = []
    for b_idx in range(10):
        lo, hi = b_idx * 0.1, (b_idx + 1) * 0.1
        mask = (y_hmm_arr >= lo) & (y_hmm_arr <= hi if b_idx == 9 else y_hmm_arr < hi)
        if np.any(mask):
            calibration_bins.append(
                {
                    "bin": f"{lo:.1f}-{hi:.1f}",
                    "count": int(np.sum(mask)),
                    "mean_predicted_psi": round(float(np.mean(y_hmm_arr[mask])), 4),
                    "empirical_occupancy_rate": round(float(np.mean(y_true_arr[mask])), 4),
                }
            )

    per_wave_val: dict[str, dict[str, Any]] = {}
    waves_arr = np.asarray(cal_waves_all)
    for w in WAVES:
        m = waves_arr == w
        per_wave_val[w] = {
            "auc_roc": round(float(roc_auc_score(y_true_arr[m], y_hmm_arr[m])), 4),
            "brier_score": round(float(brier_score_loss(y_true_arr[m], y_hmm_arr[m])), 4),
            "true_occupancy_rate": round(float(np.mean(y_true_arr[m])), 4),
            "mean_predicted_psi": round(float(np.mean(y_hmm_arr[m])), 4),
            "naive_detection_rate": round(float(np.mean(y_naive_arr[m])), 4),
        }

    validation_metrics = {
        "cv_strategy": f"{n_splits}-fold spatial GroupKFold by site_id across the {len(cal_sites)} labelled CAL sites (zero BLIND leakage)",
        "total_cal_cells_evaluated": int(len(y_true_arr)),
        "hmm_oof_auc_roc": round(float(roc_auc_score(y_true_arr, y_hmm_arr)), 4),
        "hmm_oof_brier_score": round(float(brier_score_loss(y_true_arr, y_hmm_arr)), 4),
        "hmm_oof_log_loss": round(float(log_loss(y_true_arr, y_hmm_arr)), 4),
        "hmm_accuracy_at_0_5": round(float(np.mean((y_hmm_arr >= 0.5) == y_true_arr)), 4),
        "eco_prior_only_oof_auc": round(float(roc_auc_score(y_true_arr, y_eco_arr)), 4),
        "naive_detection_accuracy": round(float(np.mean(y_naive_arr == y_true_arr)), 4),
        "per_wave": per_wave_val,
        "calibration_bins": calibration_bins,
    }

    # 2. Fit full CAL ecological model and run smoothed inference across ALL 120 sites (still zero ref label use during HMM inference)
    full_eco = _fit_ecological_submodels(cleaned, set(cal_sites), species_order)
    full_res = _evaluate_hmm_on_sites(
        cleaned,
        all_sites,
        species_order,
        full_eco,
        det_artifacts,
        n_mc_draws=200,
        seed=42,
    )

    predictions: dict[tuple[str, str, str], dict[str, Any]] = {}
    pair_trajectories: dict[tuple[str, str], dict[str, Any]] = {}

    mc = full_res["mc_psis"]  # (40, N, 4)
    ci_low = np.percentile(mc, 2.5, axis=0)
    ci_high = np.percentile(mc, 97.5, axis=0)
    mc_std = np.std(mc, axis=0)

    for i, (sid, spid) in enumerate(full_res["pairs"]):
        site_info = cleaned.sites[sid]
        sp_info = cleaned.species[spid]
        traj_waves: dict[str, Any] = {}

        for w_idx, w in enumerate(WAVES):
            psi_val = float(full_res["psi_mean"][i, w_idx])
            low_val = float(min(psi_val, ci_low[i, w_idx]))
            high_val = float(max(psi_val, ci_high[i, w_idx]))
            ci_width = max(high_val - low_val, 0.0)
            eps_out = float(full_res["eps_mean"][i, w_idx]) if w_idx < 3 else None
            gam_out = float(full_res["gam_mean"][i, w_idx]) if w_idx < 3 else None
            det_cell = det_artifacts.cell_summaries[(sid, spid, w)]
            hab_cell = cleaned.habitat_by_wave[(sid, w)]

            psi_prev = float(full_res["psi_mean"][i, w_idx - 1]) if w_idx > 0 else psi_val
            psi_w0 = float(full_res["psi_mean"][i, 0])

            cell_rec = {
                "site_id": sid,
                "region": site_info["region"],
                "split": site_info["split"],
                "species_id": spid,
                "species_name": sp_info["display_name"],
                "guild": sp_info["guild"],
                "wave": w,
                "wave_index": w_idx,
                "psi_t": round(psi_val, 4),
                "psi_prev": round(psi_prev, 4),
                "psi_w0": round(psi_w0, 4),
                "psi_delta_from_prev": round(psi_val - psi_prev, 4),
                "psi_delta_from_w0": round(psi_val - psi_w0, 4),
                "eco_prior_psi": round(float(full_res["eco_mean"][i, w_idx]), 4),
                "ci_low": round(low_val, 4),
                "ci_high": round(high_val, 4),
                "ci_width": round(ci_width, 4),
                "posterior_std": round(float(mc_std[i, w_idx]), 4),
                "extinction_prob_next": round(eps_out, 4) if eps_out is not None else None,
                "colonization_prob_next": round(gam_out, 4) if gam_out is not None else None,
                "p_effective": det_cell["p_effective"],
                "p_effective_low": det_cell["p_effective_low"],
                "p_effective_high": det_cell["p_effective_high"],
                "observed_detections": det_cell["observed_detections"],
                "naive_detected": det_cell["naive_detected"],
                "valid_surveys": det_cell["valid_surveys"],
                "total_active_minutes": det_cell["total_active_minutes"],
                "canopy_fraction": round(float(hab_cell["canopy_fraction"]), 3),
                "disturbance_index": round(float(hab_cell["disturbance_index"]), 3),
                "fragmentation": round(float(hab_cell["fragmentation"]), 3),
                "water_availability": round(float(hab_cell["water_availability"]), 3),
            }
            predictions[(sid, spid, w)] = cell_rec
            traj_waves[w] = cell_rec

        pair_trajectories[(sid, spid)] = {
            "site_id": sid,
            "region": site_info["region"],
            "split": site_info["split"],
            "species_id": spid,
            "species_name": sp_info["display_name"],
            "psi_w0": traj_waves["W0"]["psi_t"],
            "psi_w3": traj_waves["W3"]["psi_t"],
            "psi_change_w0_to_w3": round(traj_waves["W3"]["psi_t"] - traj_waves["W0"]["psi_t"], 4),
            "waves": traj_waves,
        }

    # Export readable ecological coefficients
    def _coef_dict(sub_key: str) -> dict[str, float]:
        _, clf, _, names = full_eco[sub_key]
        out = {"intercept": round(float(clf.intercept_[0]), 4)}
        for n, c in zip(names, clf.coef_[0]):
            out[n] = round(float(c), 4)
        return out

    model_params = {
        "uncertainty_method": "Joint parametric Monte Carlo (n=200) over Laplace Hessian Fisher-information parameter covariances of (p_tp, q_fp, psi0, epsilon, gamma) propagated through HMM forward-backward inference (95% percentile credible intervals).",
        "initial_occupancy_coefficients": _coef_dict("init"),
        "extinction_coefficients": _coef_dict("ext"),
        "colonization_coefficients": _coef_dict("col"),
    }

    return DynamicOccupancyResult(
        predictions=predictions,
        pair_trajectories=pair_trajectories,
        validation_metrics=validation_metrics,
        model_parameters=model_params,
    )
