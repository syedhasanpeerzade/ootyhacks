// Live biodiversity observation fetcher keyed by visible map bounding box
// Uses the public iNaturalist v1 API (CORS-enabled, no key required) with spatial caching,
// AbortController cancellation, and HTTP 429 rate-limit backoff.

const INAT_ENDPOINT = "https://api.inaturalist.org/v1/observations";
const CACHE_TTL_MS = 3 * 60 * 1000;
const MAX_CACHE_ENTRIES = 40;

const bboxCache = new Map();
let rateLimitedUntil = 0;

export const MAP_CATEGORIES = {
  mammals: { label: "Mammals", color: "#52D160" },
  birds: { label: "Birds", color: "#F5B841" },
  reptiles: { label: "Reptiles", color: "#84CC16" },
  amphibians: { label: "Amphibians", color: "#38BDF8" },
  insects: { label: "Insects", color: "#818CF8" },
  unknown: { label: "Unknown / Review", color: "#E5A93C" }
};

function classifyInatObservation(obs) {
  const iconic = (obs?.taxon?.iconic_taxon_name || "").toLowerCase();
  if (iconic === "mammalia") return "mammals";
  if (iconic === "aves") return "birds";
  if (iconic === "reptilia") return "reptiles";
  if (iconic === "amphibia") return "amphibians";
  if (iconic === "insecta") return "insects";
  return "unknown";
}

function normalizeInatPhoto(url) {
  if (!url || typeof url !== "string") return null;
  return url.replace("/square.", "/medium.").replace("square.", "medium.");
}

function roundCoord(val) {
  return Number(val).toFixed(2);
}

function makeCacheKey(bounds) {
  return [
    roundCoord(bounds.south),
    roundCoord(bounds.west),
    roundCoord(bounds.north),
    roundCoord(bounds.east)
  ].join(":");
}

function pruneCache() {
  if (bboxCache.size <= MAX_CACHE_ENTRIES) return;
  const oldestKey = bboxCache.keys().next().value;
  if (oldestKey) bboxCache.delete(oldestKey);
}

/**
 * Fetch verifiable real wildlife observations from iNaturalist inside the visible map bounds.
 * @param {{ north: number, south: number, east: number, west: number }} bounds
 * @param {{ signal?: AbortSignal }} [options]
 */
export async function fetchLiveObservationsInBounds(bounds, { signal } = {}) {
  const now = Date.now();
  if (now < rateLimitedUntil) {
    const waitSec = Math.ceil((rateLimitedUntil - now) / 1000);
    const err = new Error(`iNaturalist rate limit reached. Retrying in ${waitSec}s.`);
    err.isRateLimit = true;
    throw err;
  }

  // Clamp normalized bounds cleanly for antimeridian / valid geo bounds
  const north = Math.min(85, Math.max(-85, Number(bounds.north)));
  const south = Math.min(85, Math.max(-85, Number(bounds.south)));
  const east = Math.min(180, Math.max(-180, Number(bounds.east)));
  const west = Math.min(180, Math.max(-180, Number(bounds.west)));

  if (!(north > south) || !(east > west)) {
    return { observations: [], totalAvailable: 0, fromCache: true };
  }

  const cacheKey = makeCacheKey({ north, south, east, west });
  const cached = bboxCache.get(cacheKey);
  if (cached && now - cached.timestamp < CACHE_TTL_MS) {
    return { ...cached.payload, fromCache: true };
  }

  const params = new URLSearchParams({
    nelat: north.toFixed(4),
    nelng: east.toFixed(4),
    swlat: south.toFixed(4),
    swlng: west.toFixed(4),
    per_page: "80",
    order_by: "observed_at",
    order: "desc",
    without_taxon_id: "47126", // Exclude Plantae so wildlife markers & unidentified reviews dominate
    verifiable: "true"
  });

  const response = await fetch(`${INAT_ENDPOINT}?${params.toString()}`, {
    signal,
    headers: { Accept: "application/json" }
  });

  if (response.status === 429) {
    const retryAfter = Number(response.headers.get("Retry-After")) || 20;
    rateLimitedUntil = Date.now() + retryAfter * 1000;
    const err = new Error(`Live biodiversity feed rate-limited. Wait ${retryAfter}s and pan/retry.`);
    err.isRateLimit = true;
    throw err;
  }

  if (!response.ok) {
    throw new Error(`Live biodiversity API error (HTTP ${response.status}).`);
  }

  const json = await response.json();
  const rawResults = Array.isArray(json?.results) ? json.results : [];

  const observations = rawResults
    .filter((obs) => Array.isArray(obs?.geojson?.coordinates) && obs.geojson.coordinates.length >= 2)
    .map((obs) => {
      const [lon, lat] = obs.geojson.coordinates;
      const category = classifyInatObservation(obs);
      const commonName = obs?.taxon?.preferred_common_name;
      const scientificName = obs?.taxon?.name;
      const speciesName = commonName || scientificName || "Unidentified Observation (Needs Review)";
      const photoUrl = normalizeInatPhoto(obs?.photos?.[0]?.url);

      return {
        id: `inat-${obs.id}`,
        source: "inaturalist",
        category,
        speciesName,
        scientificName: scientificName && commonName ? scientificName : null,
        photoUrl,
        observedAt: obs.time_observed_at || obs.observed_on || obs.created_at || null,
        latitude: Number(lat),
        longitude: Number(lon),
        placeGuess: obs.place_guess || null,
        qualityGrade: obs.quality_grade || null,
        url: obs.uri || `https://www.inaturalist.org/observations/${obs.id}`
      };
    });

  const payload = {
    observations,
    totalAvailable: Number(json?.total_results ?? observations.length)
  };

  bboxCache.set(cacheKey, { timestamp: Date.now(), payload });
  pruneCache();

  return { ...payload, fromCache: false };
}
