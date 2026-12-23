"""Ecological plausibility and geographic context checks.

Uses GBIF Occurrence Search API (no API key required) when network & taxonKey
are available. Clearly distinguishes:
  - Missing metadata (latitude/longitude/habitat not supplied)
  - Regional plausibility (Western Ghats bounding box & India records)
  - Potential range conflicts (no occurrences recorded in region)

IMPORTANT:
Ecological association NEVER proves species presence, and absence of GBIF records
may reflect sampling bias rather than true absence.
"""

from __future__ import annotations

from typing import Any

import requests

from ecology_engine.taxonomy import LOCAL_WESTERN_GHATS_TAXONOMY, resolve_taxonomy

GBIF_OCCURRENCE_SEARCH_URL = "https://api.gbif.org/v1/occurrence/search"

# Approximate Western Ghats bounding box (degrees).
WG_LAT_MIN, WG_LAT_MAX = 8.0, 21.0
WG_LON_MIN, WG_LON_MAX = 72.5, 78.5


def is_within_western_ghats(latitude: float | None, longitude: float | None) -> bool | None:
    if latitude is None or longitude is None:
        return None
    return (WG_LAT_MIN <= latitude <= WG_LAT_MAX) and (WG_LON_MIN <= longitude <= WG_LON_MAX)


def assess_ecological_context(
    scientific_name: str | None,
    latitude: float | None = None,
    longitude: float | None = None,
    habitat: str | None = None,
    allow_network: bool = True,
    timeout_s: float = 6.0,
) -> dict[str, Any]:
    """Build an honest ecological context dict for an observation."""
    missing_metadata: list[str] = []
    if latitude is None or longitude is None:
        missing_metadata.append("coordinates (latitude/longitude)")
    if not habitat:
        missing_metadata.append("habitat")

    in_wg = is_within_western_ghats(latitude, longitude)
    tax = resolve_taxonomy(scientific_name, allow_network=allow_network, timeout_s=timeout_s)

    context: dict[str, Any] = {
        "scientific_name": tax.get("scientific_name"),
        "organism_group": tax.get("organism_group"),
        "taxonomy": tax.get("taxonomy", {}),
        "taxonomy_source": tax.get("source"),
        "latitude": latitude,
        "longitude": longitude,
        "habitat": habitat,
        "within_western_ghats_bbox": in_wg,
        "missing_metadata": missing_metadata,
        "gbif_india_occurrence_count": None,
        "ecological_plausibility": "insufficient_data",  # "plausible" | "unusual_for_region" | "insufficient_data"
        "notes": [],
    }

    if missing_metadata:
        context["notes"].append(f"Missing metadata: {', '.join(missing_metadata)}.")

    if in_wg is True:
        context["notes"].append("Coordinates fall inside the approximate Western Ghats bounding box.")
    elif in_wg is False:
        context["notes"].append(
            "Coordinates fall outside the approximate Western Ghats bounding box."
        )

    if not scientific_name:
        context["notes"].append("No species prediction available for ecological plausibility check.")
        return context

    # Live GBIF occurrence check for India when taxon_key is resolved.
    taxon_key = tax.get("taxon_key")
    if allow_network and taxon_key is not None:
        try:
            resp = requests.get(
                GBIF_OCCURRENCE_SEARCH_URL,
                params={"taxonKey": taxon_key, "country": "IN", "limit": 0},
                timeout=timeout_s,
            )
            if resp.status_code == 200:
                count = int(resp.json().get("count", 0))
                context["gbif_india_occurrence_count"] = count
                if count > 0:
                    context["ecological_plausibility"] = "plausible"
                    context["notes"].append(
                        f"GBIF lists {count} occurrence record(s) in India (supports plausibility; not proof of presence)."
                    )
                else:
                    context["ecological_plausibility"] = "unusual_for_region"
                    context["notes"].append(
                        "GBIF lists 0 occurrence records in India — possible range conflict, misidentification, or under-sampling."
                    )
                return context
        except Exception:
            context["notes"].append("Live GBIF occurrence lookup unavailable (offline/timeout).")

    # Offline habitat/cache hint (clearly labeled).
    cached = LOCAL_WESTERN_GHATS_TAXONOMY.get(scientific_name.strip().lower())
    if cached is not None:
        if in_wg is True or in_wg is None:
            context["ecological_plausibility"] = "plausible"
            context["notes"].append(
                f"Species is present in the local offline Western Ghats cache (typical habitats: {', '.join(cached['habitats'])})."
            )
        if habitat:
            h_low = habitat.strip().lower()
            if any(known_h in h_low or h_low in known_h for known_h in cached["habitats"]):
                context["notes"].append(f"Reported habitat '{habitat}' aligns with cached habitat profile.")
            else:
                context["notes"].append(
                    f"Reported habitat '{habitat}' differs from cached habitats ({', '.join(cached['habitats'])}); review recommended."
                )

    return context
