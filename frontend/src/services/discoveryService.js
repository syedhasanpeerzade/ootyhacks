import { apiClient, cachedGet, invalidateApiCache, peekCachedGet } from "./api";

export function fetchUnknownCandidates(opts) {
  return cachedGet("/discoveries/unknown", undefined, opts);
}

export function fetchDiscoveryClusters(opts) {
  return cachedGet("/discoveries/clusters", undefined, opts);
}

export function peekDiscoveryCache() {
  const candidates = peekCachedGet("/discoveries/unknown");
  const clusters = peekCachedGet("/discoveries/clusters");
  if (!candidates || !clusters) return null;
  return { candidates, clusters };
}

export async function runDiscoveryClustering({ eps = 0.45, min_samples = 2, modality = null } = {}) {
  const payload = { eps: Number(eps), min_samples: Number(min_samples) };
  if (modality === "audio" || modality === "image") {
    payload.modality = modality;
  }
  const { data } = await apiClient.post("/discoveries/cluster", payload);
  invalidateApiCache();
  return data;
}
