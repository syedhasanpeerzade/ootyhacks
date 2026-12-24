"""Exact Integer Linear Programming (MILP) optimizer for budget-constrained field investigation."""

from __future__ import annotations

import math
from collections import Counter
from typing import Any

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp

from . import REGIONS

VALID_SITE_SCOPES = {"blind", "cal", "all"}
SOLVER_LABEL = "scipy.optimize.milp (HiGHS exact integer programming)"


def optimize_field_sites(
    site_priorities: list[dict[str, Any]],
    budget: float = 30.0,
    min_per_region: int = 2,
    site_scope: str = "blind",
) -> dict[str, Any]:
    """Select an optimal subset of sites maximizing total scientific priority under regional & budget constraints."""
    budget_val = float(budget)
    if not math.isfinite(budget_val) or budget_val < 0.0:
        raise ValueError(f"Budget must be a finite non-negative number; received {budget!r}.")
    if isinstance(min_per_region, bool) or int(min_per_region) != min_per_region or min_per_region < 0:
        raise ValueError(f"min_per_region must be a non-negative integer; received {min_per_region!r}.")
    min_reg = int(min_per_region)

    scope_norm = str(site_scope).strip().lower() if site_scope is not None else "blind"
    if scope_norm not in VALID_SITE_SCOPES:
        raise ValueError(f"site_scope must be one of {sorted(VALID_SITE_SCOPES)}; received {site_scope!r}.")

    if scope_norm == "blind":
        candidates = [s for s in site_priorities if s["split"] == "BLIND"]
    elif scope_norm == "cal":
        candidates = [s for s in site_priorities if s["split"] == "CAL"]
    else:
        candidates = list(site_priorities)

    # Deduplicate & validate site costs: strictly one decision variable per unique site_id
    seen_ids: set[str] = set()
    unique_candidates: list[dict[str, Any]] = []
    for s in candidates:
        cost_f = float(s["audit_cost"])
        score_f = float(s["site_priority_score"])
        if not math.isfinite(cost_f) or cost_f < 0.0:
            raise ValueError(f"Invalid audit_cost ({cost_f}) for site {s.get('site_id')}.")
        if not math.isfinite(score_f):
            raise ValueError(f"Non-finite priority score for site {s.get('site_id')}.")
        if s["site_id"] not in seen_ids:
            seen_ids.add(s["site_id"])
            unique_candidates.append(s)

    def _infeasible(message: str, min_feasible: float | None = None) -> dict[str, Any]:
        return {
            "status": "infeasible",
            "solver": SOLVER_LABEL,
            "site_scope": scope_norm,
            "budget_limit": round(budget_val, 2),
            "min_per_region": min_reg,
            "minimum_feasible_budget": round(min_feasible, 2) if min_feasible is not None else None,
            "total_cost": 0.0,
            "unused_budget": round(budget_val, 2),
            "total_priority_captured": 0.0,
            "selected_count": 0,
            "regional_counts": {r: 0 for r in REGIONS},
            "constraints_satisfied": {
                "budget_ok": budget_val >= 0.0,
                "north_min_ok": min_reg == 0,
                "central_min_ok": min_reg == 0,
                "south_min_ok": min_reg == 0,
                "no_duplicate_sites": True,
                "all_satisfied": False,
            },
            "selected_sites": [],
            "message": message,
        }

    n = len(unique_candidates)
    if n == 0:
        return _infeasible(f"No candidate sites available in scope '{scope_norm}'.")

    # Quick mathematical feasibility lower bound check for clearer diagnostics
    min_possible_cost = 0.0
    for reg in REGIONS:
        reg_costs = sorted(float(s["audit_cost"]) for s in unique_candidates if s["region"] == reg)
        if len(reg_costs) < min_reg:
            return _infeasible(
                f"Region {reg} has only {len(reg_costs)} candidate sites, fewer than required {min_reg}."
            )
        min_possible_cost += sum(reg_costs[:min_reg])

    if budget_val < min_possible_cost - 1e-7:
        return _infeasible(
            f"Infeasible optimization constraints: budget={budget_val:.1f} is below the minimum cost "
            f"({min_possible_cost:.1f}) needed to select at least {min_reg} sites in each of NORTH, CENTRAL, and SOUTH.",
            min_feasible=min_possible_cost,
        )

    # Objective: maximize sum(score_i * x_i) => minimize -score_i * x_i
    scores = np.asarray([float(s["site_priority_score"]) for s in unique_candidates], dtype=np.float64)
    costs = np.asarray([float(s["audit_cost"]) for s in unique_candidates], dtype=np.float64)

    A = np.zeros((4, n), dtype=np.float64)
    A[0, :] = costs
    for r_idx, reg in enumerate(REGIONS, start=1):
        for i, s in enumerate(unique_candidates):
            if s["region"] == reg:
                A[r_idx, i] = 1.0

    lb = np.asarray([-np.inf, float(min_reg), float(min_reg), float(min_reg)], dtype=np.float64)
    ub = np.asarray([budget_val, np.inf, np.inf, np.inf], dtype=np.float64)

    res = milp(
        c=-scores,
        integrality=np.ones(n, dtype=int),
        bounds=Bounds(np.zeros(n), np.ones(n)),
        constraints=LinearConstraint(A, lb, ub),
    )

    if res.status != 0 or not res.success or res.x is None:
        return _infeasible(
            f"MILP solver did not prove optimality (status={res.status}): {res.message}",
            min_feasible=min_possible_cost,
        )

    chosen_idx = [i for i, val in enumerate(res.x) if val >= 0.5]
    selected_sites = []
    reg_counter = Counter()
    total_cost = 0.0
    total_priority = 0.0

    for idx in chosen_idx:
        s = unique_candidates[idx]
        total_cost += float(s["audit_cost"])
        total_priority += float(s["site_priority_score"])
        reg_counter[s["region"]] += 1

        top_sp = s["top_species_alerts"][0] if s["top_species_alerts"] else None
        rationale = (
            f"Priority #{s['priority_rank']} site (score {s['site_priority_score']:.1f}, cost {s['audit_cost']:.1f}). "
            f"Flags: {s['ghost_species_count']} ghost, {s['genuine_loss_species_count']} loss, {s['uncertainty_species_count']} uncertain."
        )
        if top_sp:
            rationale += f" Lead alert: {top_sp['species_name']} ({top_sp['classification']})."

        selected_sites.append({
            **s,
            "selection_rationale": rationale,
        })

    selected_sites.sort(key=lambda r: r["site_priority_score"], reverse=True)
    regional_counts = {reg: int(reg_counter.get(reg, 0)) for reg in REGIONS}

    budget_ok = total_cost <= budget_val + 1e-7
    north_ok = regional_counts["NORTH"] >= min_reg
    central_ok = regional_counts["CENTRAL"] >= min_reg
    south_ok = regional_counts["SOUTH"] >= min_reg
    no_dups = len({s["site_id"] for s in selected_sites}) == len(selected_sites)

    return {
        "status": "optimal",
        "solver": SOLVER_LABEL,
        "site_scope": scope_norm,
        "budget_limit": round(budget_val, 2),
        "min_per_region": min_reg,
        "minimum_feasible_budget": round(min_possible_cost, 2),
        "total_cost": round(total_cost, 2),
        "unused_budget": round(max(0.0, budget_val - total_cost), 2),
        "total_priority_captured": round(total_priority, 2),
        "selected_count": len(selected_sites),
        "regional_counts": regional_counts,
        "constraints_satisfied": {
            "budget_ok": budget_ok,
            "north_min_ok": north_ok,
            "central_min_ok": central_ok,
            "south_min_ok": south_ok,
            "no_duplicate_sites": no_dups,
            "all_satisfied": bool(budget_ok and north_ok and central_ok and south_ok and no_dups),
        },
        "selected_sites": selected_sites,
        "message": (
            f"Optimal field deployment verified: {len(selected_sites)} unique {scope_norm.upper()} sites "
            f"within budget {total_cost:.1f}/{budget_val:.1f} (N={regional_counts['NORTH']}, C={regional_counts['CENTRAL']}, S={regional_counts['SOUTH']})."
        ),
    }
