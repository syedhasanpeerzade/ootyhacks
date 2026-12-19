export function formatDateTime(value) {
  if (!value) return "Not recorded";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

export function formatConfidence(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "N/A";
  }
  const num = Number(value);
  const pct = num <= 1 ? num * 100 : num;
  return `${pct.toFixed(1)}%`;
}

export function formatCoordinates(lat, lon) {
  if (lat === null || lat === undefined || lon === null || lon === undefined) {
    return "No coordinates";
  }
  return `${Number(lat).toFixed(4)}, ${Number(lon).toFixed(4)}`;
}

export function humanizeLabel(value) {
  if (!value) return "Unknown";
  return String(value)
    .replace(/_/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function getStatusMeta(status) {
  switch (status) {
    case "known_species":
      return { label: "Known Species", className: "border-accent/50 bg-accentMuted text-ink" };
    case "unknown_candidate":
      return { label: "Unknown Candidate", className: "border-warn/60 bg-warn/15 text-[#E5C57B]" };
    case "uncertain":
      return { label: "Uncertain", className: "border-warn/50 bg-warn/10 text-[#DFBE73]" };
    case "environmental_noise":
      return { label: "Environmental Noise", className: "border-lineStrong bg-surfaceAlt text-inkMuted" };
    default:
      return { label: humanizeLabel(status), className: "border-line bg-surfaceAlt text-inkMuted" };
  }
}

export function getPriorityMeta(category) {
  switch (category) {
    case "critical":
      return { label: "Critical", className: "border-danger/70 bg-danger/15 text-[#E5A39F]" };
    case "high":
      return { label: "High", className: "border-warn/60 bg-warn/15 text-[#E5C57B]" };
    case "medium":
      return { label: "Medium", className: "border-tealAccent/60 bg-tealAccent/15 text-[#8ECACA]" };
    default:
      return { label: "Low", className: "border-line bg-surfaceAlt text-inkMuted" };
  }
}
