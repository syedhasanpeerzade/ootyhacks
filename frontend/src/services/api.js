import axios from "axios";

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8001"
).replace(/\/+$/, "");

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: {
    Accept: "application/json"
  }
});

const DEFAULT_CACHE_TTL_MS = 30000;
const responseCache = new Map();
const inflightRequests = new Map();
let cacheGeneration = 0;

function buildCacheKey(url, params) {
  if (!params || Object.keys(params).length === 0) return url;
  const sorted = Object.keys(params)
    .sort()
    .map((k) => `${k}=${String(params[k])}`)
    .join("&");
  return `${url}?${sorted}`;
}

export function peekCachedGet(url, params, maxAgeMs = DEFAULT_CACHE_TTL_MS) {
  const key = buildCacheKey(url, params);
  const entry = responseCache.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.ts > maxAgeMs) return undefined;
  return entry.data;
}

export async function cachedGet(
  url,
  params,
  { forceRefresh = false, ttlMs = DEFAULT_CACHE_TTL_MS, signal } = {}
) {
  const key = buildCacheKey(url, params);

  if (!forceRefresh) {
    const cached = peekCachedGet(url, params, ttlMs);
    if (cached !== undefined) return cached;
  }

  if (!forceRefresh && !signal && inflightRequests.has(key)) {
    return inflightRequests.get(key);
  }

  const reqGen = cacheGeneration;
  const req = apiClient
    .get(url, {
      ...(params ? { params } : {}),
      ...(signal ? { signal } : {})
    })
    .then(({ data }) => {
      if (reqGen === cacheGeneration) {
        responseCache.set(key, { data, ts: Date.now() });
      }
      return data;
    })
    .finally(() => {
      if (!signal) {
        inflightRequests.delete(key);
      }
    });

  if (!signal) {
    inflightRequests.set(key, req);
  }
  return req;
}

export function invalidateApiCache() {
  cacheGeneration += 1;
  responseCache.clear();
  inflightRequests.clear();
}

/**
 * Convert a FastAPI media URL (e.g. /media/spectrograms/...) to an absolute URL.
 */
export function resolveMediaUrl(path) {
  if (!path || typeof path !== "string") return null;
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE_URL}${cleanPath}`;
}

/**
 * Produce a safe, user-facing error message without leaking stack traces or raw secrets.
 */
export function extractApiError(error, fallback = "Request failed. Verify the backend server is reachable.") {
  if (axios.isAxiosError(error)) {
    if (!error.response) {
      return `Unable to reach backend at ${API_BASE_URL}. Confirm the FastAPI server is running.`;
    }
    const detail = error.response.data?.detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail;
    }
    if (Array.isArray(detail) && detail.length > 0 && detail[0]?.msg) {
      return detail.map((item) => item.msg).join("; ");
    }
    return `Server returned status ${error.response.status}.`;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}
