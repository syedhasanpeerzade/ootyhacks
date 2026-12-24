import { apiClient, cachedGet, invalidateApiCache } from "./api";

export const ghostService = {
  getOverview(opts) {
    return cachedGet("/ghost/overview", undefined, opts);
  },
  getOccupancy(params, opts) {
    return cachedGet("/ghost/occupancy", params, opts);
  },
  getTrends(params, opts) {
    return cachedGet("/ghost/trends", params, opts);
  },
  getAlerts(params, opts) {
    return cachedGet("/ghost/alerts", params, opts);
  },
  getUncertainty(opts) {
    return cachedGet("/ghost/uncertainty", undefined, opts);
  },
  getValidation(opts) {
    return cachedGet("/ghost/validation", undefined, opts);
  },
  getFieldResults(params, opts) {
    return cachedGet("/ghost/field-results", params, opts);
  },
  async runAnalysis(payload = {}) {
    const { data } = await apiClient.post("/ghost/run-analysis", payload);
    invalidateApiCache();
    return data;
  },
  async optimizeSites(payload = {}) {
    const { data } = await apiClient.post("/ghost/optimize-sites", payload);
    invalidateApiCache();
    return data;
  },
  async importDatasets(formData) {
    const { data } = await apiClient.post("/ghost/import", formData, {
      headers: { "Content-Type": "multipart/form-data" }
    });
    invalidateApiCache();
    return data;
  }
};
