import { apiClient } from "./api";

export async function fetchObservations({ status, observation_type, limit = 100 } = {}) {
  const params = { limit };
  if (status) params.status = status;
  if (observation_type) params.observation_type = observation_type;
  const { data } = await apiClient.get("/observations", { params });
  return data;
}

export async function fetchObservationById(observationId) {
  const { data } = await apiClient.get(`/observations/${observationId}`);
  return data;
}

export async function fuseObservations(payload) {
  const { data } = await apiClient.post("/observations/fuse", payload);
  return data;
}
