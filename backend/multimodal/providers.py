"""External AI / ecological data providers & verified offline wildlife reference catalog."""

from __future__ import annotations

import base64
import json
import os
import re
from typing import Any, Optional

import httpx
from pydantic import BaseModel, Field, field_validator

# Verified offline reference species knowledge base aligned with Western Ghats & seeded Canopy AI taxa.
# Used for local trait, IUCN/habitat matching when external APIs are offline or unconfigured.
OFFLINE_SPECIES_CATALOG: dict[str, dict[str, Any]] = {
    "indian peafowl": {
        "common_name": "Indian Peafowl",
        "scientific_name": "Pavo cristatus",
        "taxon_group": "Bird",
        "iucn_status": "Least Concern (LC)",
        "habitats": ["forest", "grassland", "scrub"],
        "regions": ["Western Ghats", "Nilgiris", "South Asia", "India"],
        "diurnal_pattern": "Diurnal / crepuscular calling",
        "visual_cues": ["blue", "iridescent", "train", "crest", "peacock", "bird", "plumage"],
        "acoustic_cues": ["loud honk", "may-awe", "trumpet call", "peafowl"],
        "behavior_cues": ["foraging on forest floor", "displaying plumage", "roosting"],
        "threats": ["Agricultural pesticide exposure", "Feral dog predation near villages"],
        "ecological_role": "Omnivorous seed disperser and ground insectivore",
        "similar_species": ["Grey Junglefowl (Gallus sonneratii)"],
    },
    "malabar whistling thrush": {
        "common_name": "Malabar Whistling Thrush",
        "scientific_name": "Myophonus horsfieldii",
        "taxon_group": "Bird",
        "iucn_status": "Least Concern (LC)",
        "habitats": ["forest", "wetland", "riparian stream"],
        "regions": ["Western Ghats", "Nilgiris", "Peninsular India"],
        "diurnal_pattern": "Dawn & dusk stream-side singing",
        "visual_cues": ["dark blue", "black thrush", "cobalt shoulder patch"],
        "acoustic_cues": ["human-like whistle", "melodic flute", "thrush whistle"],
        "behavior_cues": ["foraging along rocky hill streams", "early-morning whistling"],
        "threats": ["Stream siltation", "Hill-station riparian encroachment"],
        "ecological_role": "Riparian bioindicator and aquatic/terrestrial invertebrate predator",
        "similar_species": ["Blue Rock Thrush (Monticola solitarius)", "Indian Pitta (Pitta brachyura)"],
    },
    "spotted deer": {
        "common_name": "Spotted Deer",
        "scientific_name": "Axis axis",
        "taxon_group": "Mammal",
        "iucn_status": "Least Concern (LC)",
        "habitats": ["forest", "grassland", "woodland edge"],
        "regions": ["Western Ghats", "Nilgiris", "India", "Sri Lanka"],
        "diurnal_pattern": "Diurnal & crepuscular grazing",
        "visual_cues": ["white spots", "reddish coat", "antlers", "deer", "chital", "herbivore"],
        "acoustic_cues": ["alarm bark", "high shrill bark", "chital call"],
        "behavior_cues": ["herd grazing", "alarm barking at predators", "forest edge browsing"],
        "threats": ["Linear infrastructure roadkill", "Habitat fragmentation", "Feral dogs"],
        "ecological_role": "Primary prey species supporting apex carnivores and grassland browser",
        "similar_species": ["Sambar Deer (Rusa unicolor)", "Indian Muntjac (Muntiacus muntjak)"],
    },
    "asian elephant": {
        "common_name": "Asian Elephant",
        "scientific_name": "Elephas maximus",
        "taxon_group": "Mammal",
        "iucn_status": "Endangered (EN)",
        "habitats": ["forest", "grassland", "riparian corridor"],
        "regions": ["Western Ghats", "Nilgiris", "South & Southeast Asia"],
        "diurnal_pattern": "Cathemeral (active day & night, peak dusk/dawn corridors)",
        "visual_cues": ["trunk", "tusks", "large grey mammal", "ears", "elephant"],
        "acoustic_cues": ["low rumble", "infrasound", "trumpet"],
        "behavior_cues": ["corridor migration", "mud bathing", "herding", "branch stripping"],
        "threats": ["Corridor fragmentation", "Human-elephant conflict", "Linear rail/road barriers"],
        "ecological_role": "Keystone megaherbivore, long-distance seed disperser, and canopy gap creator",
        "similar_species": ["None in Asia (distinguished by twin-domed head & smaller ears)"],
    },
    "bengal tiger": {
        "common_name": "Bengal Tiger",
        "scientific_name": "Panthera tigris tigris",
        "taxon_group": "Mammal",
        "iucn_status": "Endangered (EN)",
        "habitats": ["forest", "grassland", "riparian thicket"],
        "regions": ["Western Ghats", "Nilgiris", "India", "Nepal", "Bangladesh"],
        "diurnal_pattern": "Primarily crepuscular & nocturnal trail patrolling",
        "visual_cues": ["orange coat", "black stripes", "big cat", "tiger"],
        "acoustic_cues": ["roar", "chuffing", "territorial moan"],
        "behavior_cues": ["solitary stalking", "scent marking along forest trails", "ambush"],
        "threats": ["Poaching", "Prey depletion", "Corridor bottlenecking"],
        "ecological_role": "Apex predator regulating herbivore populations across forest ecosystems",
        "similar_species": ["Indian Leopard (Panthera pardus fusca)"],
    },
    "indian leopard": {
        "common_name": "Indian Leopard",
        "scientific_name": "Panthera pardus fusca",
        "taxon_group": "Mammal",
        "iucn_status": "Vulnerable (VU)",
        "habitats": ["forest", "rocky outcrop", "forest-agriculture mosaic"],
        "regions": ["Western Ghats", "Nilgiris", "Indian Subcontinent"],
        "diurnal_pattern": "Crepuscular & nocturnal",
        "visual_cues": ["rosettes", "spotted cat", "yellow eyes", "leopard", "panther"],
        "acoustic_cues": ["rasping sawing cough", "sawing call"],
        "behavior_cues": ["arboreal resting", "nocturnal trail patrol", "solitary ambush"],
        "threats": ["Retaliatory conflict", "Snaring", "Road collisions"],
        "ecological_role": "Adaptable mesopredator/apex carnivore controlling medium mammals",
        "similar_species": ["Leopard Cat (Prionailurus bengalensis)", "Bengal Tiger (Panthera tigris)"],
    },
    "nilgiri tahr": {
        "common_name": "Nilgiri Tahr",
        "scientific_name": "Nilgiritragus hylocrius",
        "taxon_group": "Mammal",
        "iucn_status": "Endangered (EN)",
        "habitats": ["grassland", "montane shola cliff"],
        "regions": ["Western Ghats", "Nilgiris", "Anamalai", "Eravikulam"],
        "diurnal_pattern": "Diurnal (early morning and late afternoon cliff grazing)",
        "visual_cues": ["curved horns", "montane goat", "saddleback male", "cliff ungulate", "tahr"],
        "acoustic_cues": ["sharp alarm whistle", "snort"],
        "behavior_cues": ["cliff-edge browsing", "shola grassland grazing", "sentinel watch"],
        "threats": ["Invasive wattle/eucalyptus grass loss", "Climate warming of high-elevation habitats"],
        "ecological_role": "Endemic montane grazer restricted to Southern Western Ghats cliffs",
        "similar_species": ["Sambar Deer", "Domestic Goat"],
    },
    "indian pitta": {
        "common_name": "Indian Pitta",
        "scientific_name": "Pitta brachyura",
        "taxon_group": "Bird",
        "iucn_status": "Least Concern (LC)",
        "habitats": ["forest", "moist deciduous scrub"],
        "regions": ["Western Ghats", "Central & Southern India"],
        "diurnal_pattern": "Dawn & dusk calling",
        "visual_cues": ["bright green", "crimson vent", "blue wing", "short tail", "pitta"],
        "acoustic_cues": ["wheeet-tew", "double-note whistle"],
        "behavior_cues": ["leaf-litter tossing", "migratory understory foraging"],
        "threats": ["Understory clearing", "Window collisions during migration"],
        "ecological_role": "Soil insectivore & bioindicator of intact leaf-litter forest floors",
        "similar_species": ["Malabar Whistling Thrush", "Blue-winged Pitta"],
    },
    "indian scops owl": {
        "common_name": "Indian Scops Owl",
        "scientific_name": "Otus bakkamoena",
        "taxon_group": "Bird",
        "iucn_status": "Least Concern (LC)",
        "habitats": ["forest", "woodland"],
        "regions": ["Western Ghats", "South Asia"],
        "diurnal_pattern": "Strictly nocturnal",
        "visual_cues": ["ear tufts", "camouflaged grey-brown owl", "owl"],
        "acoustic_cues": ["soft single wook", "owl hoot", "nocturnal call"],
        "behavior_cues": ["cavity roosting", "nocturnal insect/rodent hawking"],
        "threats": ["Loss of mature nesting tree cavities", "Rodenticide bioaccumulation"],
        "ecological_role": "Nocturnal predator regulating large insects and small rodents",
        "similar_species": ["Collared Scops Owl (Otus lettia)", "Oriental Scops Owl (Otus sunia)"],
    },
}


class GeminiMultimodalOutput(BaseModel):
    common_name: str = "Unknown"
    scientific_name: Optional[str] = None
    taxon_group: str = "Unknown"
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    signal_type: str = "uncertain"
    speech_transcript: Optional[str] = None
    visual_traits: list[str] = Field(default_factory=list)
    behavior_cues: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)

    @field_validator("common_name", "taxon_group", "signal_type", mode="before")
    @classmethod
    def _coerce_non_null_str(cls, v: Any, info: Any) -> str:
        if v is None or not str(v).strip():
            return "Unknown" if info.field_name != "signal_type" else "uncertain"
        return str(v).strip()

    @field_validator("visual_traits", "behavior_cues", "limitations", mode="before")
    @classmethod
    def _coerce_list(cls, v: Any) -> list[str]:
        if not v:
            return []
        if isinstance(v, list):
            return [str(x).strip() for x in v if x is not None and str(x).strip()]
        return [str(v).strip()]


def lookup_catalog_species(name_or_sci: str | None) -> dict[str, Any] | None:
    if not name_or_sci:
        return None
    q = name_or_sci.strip().lower()
    if q in OFFLINE_SPECIES_CATALOG:
        return OFFLINE_SPECIES_CATALOG[q]
    for entry in OFFLINE_SPECIES_CATALOG.values():
        if q == (entry.get("scientific_name") or "").lower() or q in entry["common_name"].lower():
            return entry
    return None


def _valid_api_key(key_name: str, placeholder_prefix: str = "your_") -> str | None:
    from dotenv import load_dotenv
    from pathlib import Path

    val = (os.getenv(key_name) or "").strip()
    if not val:
        env_path = Path(__file__).resolve().parents[1] / ".env"
        if env_path.is_file():
            load_dotenv(env_path, override=True)
            val = (os.getenv(key_name) or "").strip()
    if not val or val.lower().startswith(placeholder_prefix) or "here" in val.lower():
        return None
    return val


def _extract_json_block(text: str) -> dict[str, Any] | None:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.IGNORECASE | re.DOTALL).strip()
    try:
        obj = json.loads(text)
        return obj if isinstance(obj, dict) else None
    except Exception:
        match = re.search(r"\{.*\}", text, flags=re.DOTALL)
        if not match:
            return None
        try:
            obj = json.loads(match.group(0))
            return obj if isinstance(obj, dict) else None
        except Exception:
            return None


async def analyze_bytes_with_gemini(
    *,
    raw_bytes: bytes,
    mime_type: str,
    prompt_instruction: str,
    api_usage: dict[str, Any],
    timeout_s: float = 15.0,
) -> GeminiMultimodalOutput | None:
    """Optional validated Gemini REST call for audio, speech transcription, image, or short video bytes."""
    api_key = _valid_api_key("GEMINI_API_KEY")
    if not api_key:
        return None
    # Guard inline size cleanly (< 12 MB payload per Gemini inlineData guidance)
    if len(raw_bytes) > 12 * 1024 * 1024:
        return None

    primary = (os.getenv("GEMINI_MODEL") or "gemini-3.5-flash-lite").strip()
    model_candidates = [m for m in dict.fromkeys([primary, "gemini-3.5-flash-lite", "gemini-flash-latest", "gemini-3.5-flash"]) if m]
    payload = {
        "contents": [
            {
                "parts": [
                    {"text": prompt_instruction + "\nReturn strict JSON only matching {common_name, scientific_name, taxon_group, confidence, signal_type, speech_transcript, visual_traits, behavior_cues, limitations}."},
                    {
                        "inlineData": {
                            "mimeType": mime_type,
                            "data": base64.b64encode(raw_bytes).decode("ascii"),
                        }
                    },
                ]
            }
        ],
        "generationConfig": {"temperature": 0.1, "responseMimeType": "application/json"},
    }

    api_usage["gemini_attempts"] = api_usage.get("gemini_attempts", 0) + 1
    try:
        async with httpx.AsyncClient(timeout=timeout_s) as client:
            data = None
            for model in model_candidates:
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
                resp = await client.post(url, params={"key": api_key}, json=payload)
                if resp.status_code == 200:
                    data = resp.json()
                    break
                if resp.status_code not in (404, 429, 503):
                    break
            if data is None:
                api_usage["gemini_errors"] = api_usage.get("gemini_errors", 0) + 1
                return None
            parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
            text = "\n".join(p.get("text", "") for p in parts if isinstance(p, dict) and p.get("text")).strip()
            parsed = _extract_json_block(text)
            if not parsed:
                api_usage["gemini_invalid_responses"] = api_usage.get("gemini_invalid_responses", 0) + 1
                return None
            validated = GeminiMultimodalOutput.model_validate(parsed)
            api_usage["gemini_success"] = api_usage.get("gemini_success", 0) + 1
            return validated
    except Exception:
        api_usage["gemini_errors"] = api_usage.get("gemini_errors", 0) + 1
        return None


async def fetch_gbif_species_and_occurrences(
    *,
    species_name: str | None,
    latitude: float | None,
    longitude: float | None,
    api_usage: dict[str, Any],
    allow_network: bool = True,
) -> dict[str, Any]:
    """Query public GBIF API for taxonomy & regional occurrence validation when network is allowed."""
    if not allow_network or not species_name:
        return {"queried": False, "source": "GBIF (skipped/offline)"}

    base = (os.getenv("GBIF_API_BASE_URL") or "https://api.gbif.org/v1").rstrip("/")
    out: dict[str, Any] = {"queried": True, "source": "GBIF REST API v1"}
    api_usage["gbif_calls"] = api_usage.get("gbif_calls", 0) + 1
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            sp_resp = await client.get(f"{base}/species/match", params={"name": species_name})
            if sp_resp.status_code == 200:
                m = sp_resp.json()
                usage_key = m.get("usageKey")
                out["matched_scientific_name"] = m.get("scientificName")
                out["match_type"] = m.get("matchType")
                out["taxon_key"] = usage_key
                out["kingdom"] = m.get("kingdom")
                out["family"] = m.get("family")

                if usage_key and latitude is not None and longitude is not None:
                    # Search +/- 0.5 degree geographic bounding box around observation coordinates
                    occ_resp = await client.get(
                        f"{base}/occurrence/search",
                        params={
                            "taxonKey": usage_key,
                            "decimalLatitude": f"{max(-90.0, latitude - 0.5)},{min(90.0, latitude + 0.5)}",
                            "decimalLongitude": f"{max(-180.0, longitude - 0.5)},{min(180.0, longitude + 0.5)}",
                            "limit": 1,
                        },
                    )
                    if occ_resp.status_code == 200:
                        out["nearby_occurrence_count"] = int(occ_resp.json().get("count", 0))
    except Exception as exc:
        out["error"] = f"GBIF lookup unavailable: {type(exc).__name__}"
    return out


async def fetch_open_meteo_context(
    *,
    latitude: float | None,
    longitude: float | None,
    api_usage: dict[str, Any],
    allow_network: bool = True,
) -> dict[str, Any]:
    """Query keyless Open-Meteo API for current weather/elevation context when GPS coordinates exist."""
    if latitude is None or longitude is None:
        return {"available": False, "reason": "No GPS coordinates provided."}
    if not allow_network:
        return {"available": False, "reason": "Network lookup disabled (offline mode)."}

    base = (os.getenv("OPEN_METEO_BASE_URL") or "https://api.open-meteo.com/v1").rstrip("/")
    api_usage["open_meteo_calls"] = api_usage.get("open_meteo_calls", 0) + 1
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.get(
                f"{base}/forecast",
                params={
                    "latitude": latitude,
                    "longitude": longitude,
                    "current": "temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,cloud_cover",
                },
            )
            if resp.status_code == 200:
                payload = resp.json()
                return {
                    "available": True,
                    "source": "Open-Meteo API v1",
                    "elevation_m": payload.get("elevation"),
                    "current_weather": payload.get("current", {}),
                }
    except Exception as exc:
        return {"available": False, "reason": f"Open-Meteo unavailable: {type(exc).__name__}"}
    return {"available": False, "reason": "Open-Meteo returned no data."}
