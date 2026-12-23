"""Taxonomic resolution across animals, plants, and fungi using GBIF API v1.

Features:
  - Uses the official open GBIF Species Match API (no API key required):
      https://api.gbif.org/v1/species/match?name=<scientific_name>
  - Falls back cleanly to a small, clearly labeled local Western Ghats reference
    cache when offline or rate-limited (covering mammals, birds, reptiles,
    amphibians, insects, plants, and fungi).
  - Never fabricates taxonomy for unknown names.
"""

from __future__ import annotations

from typing import Any

import requests

GBIF_SPECIES_MATCH_URL = "https://api.gbif.org/v1/species/match"

# Small offline fallback reference cache of representative Western Ghats taxa
# spanning multiple kingdoms/classes (NOT an exhaustive species checklist!).
LOCAL_WESTERN_GHATS_TAXONOMY: dict[str, dict[str, Any]] = {
    "myophonus horsfieldii": {
        "canonical_name": "Myophonus horsfieldii",
        "common_name": "Malabar Whistling Thrush",
        "kingdom": "Animalia",
        "phylum": "Chordata",
        "class": "Aves",
        "order": "Passeriformes",
        "family": "Muscicapidae",
        "genus": "Myophonus",
        "organism_group": "animal",
        "habitats": ["montane stream", "shola forest", "evergreen forest"],
    },
    "nilgiritragus hylocrius": {
        "canonical_name": "Nilgiritragus hylocrius",
        "common_name": "Nilgiri Tahr",
        "kingdom": "Animalia",
        "phylum": "Chordata",
        "class": "Mammalia",
        "order": "Artiodactyla",
        "family": "Bovidae",
        "genus": "Nilgiritragus",
        "organism_group": "animal",
        "habitats": ["montane grassland", "cliff", "shola edge"],
    },
    "nasikabatrachus sahyadrensis": {
        "canonical_name": "Nasikabatrachus sahyadrensis",
        "common_name": "Purple Frog",
        "kingdom": "Animalia",
        "phylum": "Chordata",
        "class": "Amphibia",
        "order": "Anura",
        "family": "Nasikabatrachidae",
        "genus": "Nasikabatrachus",
        "organism_group": "animal",
        "habitats": ["moist soil", "stream bank", "evergreen forest"],
    },
    "ophiophagus hannah": {
        "canonical_name": "Ophiophagus hannah",
        "common_name": "King Cobra",
        "kingdom": "Animalia",
        "phylum": "Chordata",
        "class": "Reptilia",
        "order": "Squamata",
        "family": "Elapidae",
        "genus": "Ophiophagus",
        "organism_group": "animal",
        "habitats": ["tropical forest", "stream", "bamboo thicket"],
    },
    "papilio buddha": {
        "canonical_name": "Papilio buddha",
        "common_name": "Malabar Banded Peacock",
        "kingdom": "Animalia",
        "phylum": "Arthropoda",
        "class": "Insecta",
        "order": "Lepidoptera",
        "family": "Papilionidae",
        "genus": "Papilio",
        "organism_group": "animal",
        "habitats": ["evergreen forest", "moist deciduous forest", "canopy clearing"],
    },
    "strobilanthes kunthiana": {
        "canonical_name": "Strobilanthes kunthiana",
        "common_name": "Neelakurinji",
        "kingdom": "Plantae",
        "phylum": "Tracheophyta",
        "class": "Magnoliopsida",
        "order": "Lamiales",
        "family": "Acanthaceae",
        "genus": "Strobilanthes",
        "organism_group": "plant",
        "habitats": ["shola grassland", "montane slope"],
    },
    "ganoderma lucidum": {
        "canonical_name": "Ganoderma lucidum",
        "common_name": "Reishi / Lacquered Bracket Fungus",
        "kingdom": "Fungi",
        "phylum": "Basidiomycota",
        "class": "Agaricomycetes",
        "order": "Polyporales",
        "family": "Polyporaceae",
        "genus": "Ganoderma",
        "organism_group": "fungi",
        "habitats": ["decaying hardwood", "moist forest floor"],
    },
}


def kingdom_to_organism_group(kingdom: str | None) -> str:
    """Map GBIF kingdom name to broad UI/schema organism_group."""
    if not kingdom:
        return "other"
    k = kingdom.strip().lower()
    if k == "animalia":
        return "animal"
    if k == "plantae":
        return "plant"
    if k == "fungi":
        return "fungi"
    return "other"


def resolve_taxonomy(
    scientific_name: str | None,
    allow_network: bool = True,
    timeout_s: float = 6.0,
) -> dict[str, Any]:
    """Resolve taxonomic classification for a scientific name.

    Tries GBIF Species Match API first (when `allow_network=True`), then checks
    the small local offline cache. Returns honest `source="unresolved"` if not found.
    """
    if not scientific_name or not scientific_name.strip():
        return {
            "resolved": False,
            "source": "none",
            "scientific_name": None,
            "taxon_key": None,
            "organism_group": None,
            "taxonomy": {},
            "note": "No scientific name provided for taxonomic lookup.",
        }

    query = scientific_name.strip()

    # 1. Try open GBIF Species Match API (no key needed).
    if allow_network:
        try:
            resp = requests.get(
                GBIF_SPECIES_MATCH_URL,
                params={"name": query},
                timeout=timeout_s,
            )
            if resp.status_code == 200:
                data = resp.json()
                match_type = data.get("matchType", "NONE")
                if match_type in {"EXACT", "FUZZY"} and data.get("usageKey"):
                    kingdom = data.get("kingdom")
                    return {
                        "resolved": True,
                        "source": "gbif_api_v1",
                        "match_type": match_type,
                        "gbif_match_confidence": data.get("confidence"),
                        "scientific_name": data.get("canonicalName") or data.get("scientificName"),
                        "taxon_key": data.get("usageKey"),
                        "rank": data.get("rank"),
                        "status": data.get("status"),
                        "organism_group": kingdom_to_organism_group(kingdom),
                        "taxonomy": {
                            "kingdom": kingdom,
                            "phylum": data.get("phylum"),
                            "class": data.get("class"),
                            "order": data.get("order"),
                            "family": data.get("family"),
                            "genus": data.get("genus"),
                        },
                        "note": "Resolved live via GBIF Species Match API.",
                    }
        except Exception:
            # Network unavailable or timed out -> proceed silently to local fallback.
            pass

    # 2. Local offline Western Ghats fallback cache (clearly labeled).
    cached = LOCAL_WESTERN_GHATS_TAXONOMY.get(query.lower())
    if cached is not None:
        return {
            "resolved": True,
            "source": "local_western_ghats_cache",
            "scientific_name": cached["canonical_name"],
            "common_name": cached["common_name"],
            "taxon_key": None,
            "organism_group": cached["organism_group"],
            "taxonomy": {
                "kingdom": cached["kingdom"],
                "phylum": cached["phylum"],
                "class": cached["class"],
                "order": cached["order"],
                "family": cached["family"],
                "genus": cached["genus"],
            },
            "known_habitats": cached["habitats"],
            "note": "Resolved via local offline Western Ghats reference cache (not live GBIF).",
        }

    return {
        "resolved": False,
        "source": "unresolved",
        "scientific_name": query,
        "taxon_key": None,
        "organism_group": None,
        "taxonomy": {},
        "note": "Taxon could not be resolved (offline or no match found).",
    }
