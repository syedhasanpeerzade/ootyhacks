import { apiClient, invalidateApiCache } from "./api";

export async function analyzeImageUpload(file, metadata = {}, onUploadProgress) {
  const formData = new FormData();
  formData.append("file", file);

  const optionalKeys = [
    "latitude",
    "longitude",
    "habitat_id",
    "source_sensor_id",
    "event_group_id",
    "observed_at",
    "notes"
  ];
  for (const key of optionalKeys) {
    const val = metadata[key];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      formData.append(key, String(val).trim());
    }
  }

  const { data } = await apiClient.post("/images/analyze", formData, {
    headers: { "Content-Type": "multipart/form-data" },
    timeout: 60000,
    onUploadProgress: (evt) => {
      if (typeof onUploadProgress === "function" && evt.total) {
        onUploadProgress(Math.round((evt.loaded * 100) / evt.total));
      }
    }
  });
  invalidateApiCache();
  return data;
}
