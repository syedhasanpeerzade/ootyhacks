import axios from "axios";

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:8000"
).replace(/\/+$/, "");

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: {
    Accept: "application/json"
  }
});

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
