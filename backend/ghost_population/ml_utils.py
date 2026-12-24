"""Pure NumPy + SciPy statistical & evaluation utilities (immune to blocked sklearn DLLs)."""

from __future__ import annotations

import logging
from collections import defaultdict
from typing import Iterator

import numpy as np
from scipy.optimize import minimize
from scipy.special import expit
from scipy.stats import rankdata

logger = logging.getLogger(__name__)

L2_MIN_C = 1e-4


class NumpyStandardScaler:
    """Zero-mean, unit-variance feature scaler."""

    def __init__(self) -> None:
        self.mean_: np.ndarray | None = None
        self.scale_: np.ndarray | None = None

    def fit_transform(self, X: np.ndarray) -> np.ndarray:
        self.mean_ = np.mean(X, axis=0)
        std = np.std(X, axis=0)
        self.scale_ = np.where(std < 1e-8, 1.0, std)
        return (X - self.mean_) / self.scale_

    def transform(self, X: np.ndarray) -> np.ndarray:
        if self.mean_ is None or self.scale_ is None:
            raise ValueError("NumpyStandardScaler must be fitted before calling transform().")
        return (X - self.mean_) / self.scale_


class NumpyLogisticRegression:
    """L2-penalized logistic regression trained via exact analytical gradient + SciPy L-BFGS-B."""

    def __init__(self, C: float = 1.0, max_iter: int = 1000, solver: str = "lbfgs") -> None:
        self.C = float(C)
        self.max_iter = int(max_iter)
        self.solver = solver
        self.intercept_: np.ndarray = np.zeros(1, dtype=np.float64)
        self.coef_: np.ndarray = np.zeros((1, 1), dtype=np.float64)
        self.converged_: bool = True

    def fit(self, X: np.ndarray, y: np.ndarray) -> "NumpyLogisticRegression":
        _, n_features = X.shape
        y_f = y.astype(np.float64)
        lam = 1.0 / max(self.C, L2_MIN_C)

        def loss_and_grad(params: np.ndarray) -> tuple[float, np.ndarray]:
            b = params[0]
            w = params[1:]
            # Unclipped linear predictor guarantees exact consistency between objective and gradient
            z = b + X @ w
            p = expit(z)
            nll = float(np.sum(np.logaddexp(0.0, z) - y_f * z))
            reg = 0.5 * lam * float(np.dot(w, w))
            diff = p - y_f
            grad = np.empty_like(params)
            grad[0] = float(np.sum(diff))
            grad[1:] = X.T @ diff + lam * w
            return nll + reg, grad

        w0 = np.zeros(n_features + 1, dtype=np.float64)
        res = minimize(
            loss_and_grad,
            w0,
            jac=True,
            method="L-BFGS-B",
            options={"maxiter": self.max_iter, "ftol": 1e-10, "gtol": 1e-7},
        )
        self.converged_ = bool(res.success)
        if not res.success:
            logger.warning("NumpyLogisticRegression L-BFGS-B warning: %s", res.message)
        self.intercept_ = np.asarray([float(res.x[0])], dtype=np.float64)
        self.coef_ = np.asarray([res.x[1:]], dtype=np.float64)
        return self

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        z = float(self.intercept_[0]) + X @ self.coef_[0]
        p1 = expit(z)
        return np.column_stack([1.0 - p1, p1])


def site_group_kfold_indices(
    groups: list[str],
    n_splits: int,
    region_by_group: dict[str, str] | None = None,
) -> Iterator[tuple[np.ndarray, np.ndarray]]:
    """Deterministic (optionally region-stratified) group k-fold splitter with zero site overlap."""
    unique_groups: list[str] = []
    seen: set[str] = set()
    for g in groups:
        if g not in seen:
            seen.add(g)
            unique_groups.append(g)

    if len(unique_groups) < 2:
        raise ValueError(f"At least 2 unique groups are required for GroupKFold; got {len(unique_groups)}.")

    k = max(2, min(n_splits, len(unique_groups)))

    # Order groups stratified round-robin across regions so every fold gets balanced regional representation
    ordered_groups: list[str] = []
    if region_by_group:
        buckets: dict[str, list[str]] = defaultdict(list)
        for g in sorted(unique_groups):
            buckets[region_by_group.get(g, "UNKNOWN")].append(g)
        reg_keys = sorted(buckets.keys())
        idx_map = {rk: 0 for rk in reg_keys}
        while len(ordered_groups) < len(unique_groups):
            for rk in reg_keys:
                pos = idx_map[rk]
                if pos < len(buckets[rk]):
                    ordered_groups.append(buckets[rk][pos])
                    idx_map[rk] = pos + 1
    else:
        ordered_groups = sorted(unique_groups)

    group_to_fold = {g: idx % k for idx, g in enumerate(ordered_groups)}
    all_idx = np.arange(len(groups), dtype=np.int32)
    fold_ids = np.asarray([group_to_fold[g] for g in groups], dtype=np.int32)

    for f in range(k):
        val_mask = fold_ids == f
        yield all_idx[~val_mask], all_idx[val_mask]


def roc_auc_score_np(y_true: np.ndarray, y_score: np.ndarray) -> float:
    """Exact rank-based ROC AUC with tie handling."""
    y_t = np.asarray(y_true, dtype=np.int32)
    y_s = np.asarray(y_score, dtype=np.float64)
    if len(y_t) == 0:
        return 0.5
    n_pos = int(np.sum(y_t == 1))
    n_neg = int(np.sum(y_t == 0))
    if n_pos == 0 or n_neg == 0:
        return 0.5
    ranks = rankdata(y_s, method="average")
    pos_rank_sum = float(np.sum(ranks[y_t == 1]))
    auc = (pos_rank_sum - n_pos * (n_pos + 1) / 2.0) / float(n_pos * n_neg)
    return float(auc)


def brier_score_loss_np(y_true: np.ndarray, y_prob: np.ndarray) -> float:
    y_t = np.asarray(y_true, dtype=np.float64)
    y_p = np.asarray(y_prob, dtype=np.float64)
    if len(y_t) == 0:
        return 0.0
    return float(np.mean((y_p - y_t) ** 2))


def log_loss_np(y_true: np.ndarray, y_prob: np.ndarray, eps: float = 1e-12) -> float:
    y_t = np.asarray(y_true, dtype=np.float64)
    if len(y_t) == 0:
        return 0.0
    y_p = np.clip(np.asarray(y_prob, dtype=np.float64), eps, 1.0 - eps)
    return float(-np.mean(y_t * np.log(y_p) + (1.0 - y_t) * np.log(1.0 - y_p)))
