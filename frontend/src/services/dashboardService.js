import { apiClient, cachedGet, peekCachedGet } from "./api";

export async function fetchHealth() {
  const { data } = await apiClient.get("/health");
  return data;
}

export function fetchDashboardSummary(opts) {
  return cachedGet("/dashboard/summary", undefined, opts);
}

export function fetchRecentObservations(limit = 20, opts) {
  return cachedGet("/dashboard/recent-observations", { limit }, opts);
}

export function fetchObservationLocations(limit = 200, opts) {
  return cachedGet("/dashboard/locations", { limit }, opts);
}

export function fetchAlerts(includeAcknowledged = false, limit = 50, opts) {
  return cachedGet("/dashboard/alerts", { include_acknowledged: includeAcknowledged, limit }, opts);
}

export function fetchHabitats(opts) {
  return cachedGet("/ecology/habitats", undefined, opts);
}

export function fetchSpecies(opts) {
  return cachedGet("/species", undefined, opts);
}

export function peekDashboardCache() {
  const summary = peekCachedGet("/dashboard/summary");
  const recent = peekCachedGet("/dashboard/recent-observations", { limit: 50 });
  const locations = peekCachedGet("/dashboard/locations", { limit: 200 });
  const habitats = peekCachedGet("/ecology/habitats");
  const species = peekCachedGet("/species");
  const unknowns = peekCachedGet("/discoveries/unknown");
  if (!summary || !recent || !locations || !habitats || !species || !unknowns) {
    return null;
  }
  return { summary, recent, locations, habitats, species, unknowns };
}

export function peekCorridorCache() {
  const summary = peekCachedGet("/dashboard/summary");
  const habitats = peekCachedGet("/ecology/habitats");
  const observations = peekCachedGet("/dashboard/recent-observations", { limit: 100 });
  if (!summary || !habitats || !observations) return null;
  return { summary, habitats, observations };
}

export function peekFieldResearchCache() {
  const habitats = peekCachedGet("/ecology/habitats");
  const locations = peekCachedGet("/dashboard/locations", { limit: 200 });
  if (!habitats || !locations) return null;
  return { habitats, locations };
}

export function peekAlertsCache(includeAcknowledged = false, limit = 100) {
  return peekCachedGet("/dashboard/alerts", { include_acknowledged: includeAcknowledged, limit });
}
