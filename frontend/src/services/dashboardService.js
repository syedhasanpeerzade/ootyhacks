import { apiClient } from "./api";

export async function fetchHealth() {
  const { data } = await apiClient.get("/health");
  return data;
}

export async function fetchDashboardSummary() {
  const { data } = await apiClient.get("/dashboard/summary");
  return data;
}

export async function fetchRecentObservations(limit = 20) {
  const { data } = await apiClient.get("/dashboard/recent-observations", {
    params: { limit }
  });
  return data;
}

export async function fetchObservationLocations(limit = 200) {
  const { data } = await apiClient.get("/dashboard/locations", {
    params: { limit }
  });
  return data;
}

export async function fetchAlerts(includeAcknowledged = false, limit = 50) {
  const { data } = await apiClient.get("/dashboard/alerts", {
    params: { include_acknowledged: includeAcknowledged, limit }
  });
  return data;
}

export async function fetchHabitats() {
  const { data } = await apiClient.get("/ecology/habitats");
  return data;
}

export async function fetchSpecies() {
  const { data } = await apiClient.get("/species");
  return data;
}
