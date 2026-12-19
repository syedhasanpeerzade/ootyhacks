import { apiClient } from "./api";

export async function fetchUnknownCandidates() {
  const { data } = await apiClient.get("/discoveries/unknown");
  return data;
}

export async function fetchDiscoveryClusters() {
  const { data } = await apiClient.get("/discoveries/clusters");
  return data;
}

export async function runDiscoveryClustering({ eps = 0.45, min_samples = 2, modality = null } = {}) {
  const payload = { eps: Number(eps), min_samples: Number(min_samples) };
  if (modality === "audio" || modality === "image") {
    payload.modality = modality;
  }
  const { data } = await apiClient.post("/discoveries/cluster", payload);
  return data;
}
