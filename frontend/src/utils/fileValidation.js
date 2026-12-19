const ALLOWED_AUDIO_EXTENSIONS = [".wav", ".mp3", ".ogg", ".flac", ".m4a"];
const ALLOWED_IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".bmp", ".webp"];

export const MAX_AUDIO_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB client guard
export const MAX_IMAGE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB client guard

function getExtension(filename = "") {
  const idx = filename.lastIndexOf(".");
  return idx >= 0 ? filename.slice(idx).toLowerCase() : "";
}

export function validateAudioFile(file) {
  if (!file) return "Select an audio file to continue.";
  const ext = getExtension(file.name);
  if (!ALLOWED_AUDIO_EXTENSIONS.includes(ext)) {
    return `Unsupported audio format (${ext || "unknown"}). Permitted: ${ALLOWED_AUDIO_EXTENSIONS.join(", ")}.`;
  }
  if (file.size === 0) {
    return "Selected audio file is empty.";
  }
  if (file.size > MAX_AUDIO_SIZE_BYTES) {
    return "Audio file exceeds the 25 MB client upload limit.";
  }
  return null;
}

export function validateImageFile(file) {
  if (!file) return "Select a camera-trap image file to continue.";
  const ext = getExtension(file.name);
  if (!ALLOWED_IMAGE_EXTENSIONS.includes(ext)) {
    return `Unsupported image format (${ext || "unknown"}). Permitted: ${ALLOWED_IMAGE_EXTENSIONS.join(", ")}.`;
  }
  if (file.size === 0) {
    return "Selected image file is empty.";
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return "Image file exceeds the 15 MB client upload limit.";
  }
  return null;
}

export function formatFileSize(bytes) {
  if (!bytes && bytes !== 0) return "Unknown";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
