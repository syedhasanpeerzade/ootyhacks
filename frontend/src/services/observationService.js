import { apiClient, cachedGet, invalidateApiCache, peekCachedGet } from "./api";

export function fetchObservations({ status, observation_type, limit = 100 } = {}, opts) {
  const params = { limit };
  if (status) params.status = status;
  if (observation_type) params.observation_type = observation_type;
  return cachedGet("/observations", params, opts);
}

export function peekResearchCache() {
  const observations = peekCachedGet("/observations", { limit: 200 });
  const species = peekCachedGet("/species");
  if (!observations || !species) return null;
  return { observations, species };
}

export function peekEvidenceCache() {
  return peekCachedGet("/observations", { limit: 150 });
}

export async function fetchObservationById(observationId) {
  const { data } = await apiClient.get(`/observations/${observationId}`);
  return data;
}

export async function fuseObservations(payload) {
  const { data } = await apiClient.post("/observations/fuse", payload);
  invalidateApiCache();
  return data;
}
