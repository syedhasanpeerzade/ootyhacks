import { apiClient, cachedGet } from "./api";

export const multimodalService = {
  async submitObservation(formData, { onUploadProgress } = {}) {
    const { data } = await apiClient.post("/multimodal/analyze", formData, {
      headers: { "Content-Type": "multipart/form-data" },
      timeout: 60000,
      onUploadProgress
    });
    return data;
  },
  async getRunStatus(runId, { signal } = {}) {
    const { data } = await apiClient.get(`/multimodal/runs/${encodeURIComponent(runId)}`, { signal });
    return data;
  },
  listRuns(limit = 20, opts) {
    return cachedGet("/multimodal/runs", { limit }, opts);
  },
  async exportReport(runId) {
    const { data } = await apiClient.get(`/multimodal/runs/${encodeURIComponent(runId)}/report`);
    return data;
  }
};
