import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, X } from "lucide-react";
import { analyzeImageUpload } from "../services/visualService";
import { extractApiError } from "../services/api";
import { formatFileSize, validateImageFile } from "../utils/fileValidation";
import { formatConfidence } from "../utils/formatters";
import { UploadIcon } from "../components/common/Icons";
import { PriorityBadge, ProvenanceBadge, StatusBadge } from "../components/common/StatusBadge";
import { Disclosure, InfoTip, NoticeBanner } from "../components/common/StateViews";

export default function VisualIntelligence() {
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);

  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [sensorId, setSensorId] = useState("");
  const [eventGroupId, setEventGroupId] = useState("");

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const clearSelectedFile = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(null);
    setPreviewUrl(null);
    setResult(null);
    setError(null);
    setUploadProgress(0);
  };

  const handleSelectFile = (selected) => {
    setError(null);
    setResult(null);
    setUploadProgress(0);
    const validationError = validateImageFile(selected);
    if (validationError) {
      setFile(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      setError(validationError);
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(selected);
    setPreviewUrl(URL.createObjectURL(selected));
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setDragActive(false);
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) handleSelectFile(dropped);
  };

  const validateCoordinates = () => {
    const hasLat = latitude.trim() !== "";
    const hasLon = longitude.trim() !== "";
    if (hasLat !== hasLon) {
      return "Provide both Latitude and Longitude together, or leave both blank.";
    }
    if (hasLat && (Number(latitude) < -90 || Number(latitude) > 90)) {
      return "Latitude must be between -90 and 90.";
    }
    if (hasLon && (Number(longitude) < -180 || Number(longitude) > 180)) {
      return "Longitude must be between -180 and 180.";
    }
    return null;
  };

  const handleAnalyze = async (event) => {
    event.preventDefault();
    const validationError = validateImageFile(file) || validateCoordinates();
    if (validationError) {
      setError(validationError);
      return;
    }
    setAnalyzing(true);
    setError(null);
    setUploadProgress(0);
    try {
      const data = await analyzeImageUpload(
        file,
        {
          latitude,
          longitude,
          source_sensor_id: sensorId,
          event_group_id: eventGroupId
        },
        setUploadProgress
      );
      setResult(data);
    } catch (err) {
      setError(extractApiError(err, "Image analysis failed."));
    } finally {
      setAnalyzing(false);
    }
  };

  const imgWidth = result?.image_width || 1;
  const imgHeight = result?.image_height || 1;

  return (
    <div className="snap-section grid grid-cols-1 lg:grid-cols-12 gap-5">
      <form
        onSubmit={handleAnalyze}
        className="lg:col-span-5 rounded-xl border border-line bg-surface p-4 space-y-4 shadow-card self-start"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink">1. Upload Photo</h2>
          <InfoTip
            label="Image upload tips"
            text="Accepts JPG, PNG, WEBP, or BMP up to 15 MB. Detections and bounding boxes appear directly over your preview."
          />
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          className={`rounded-lg border border-dashed p-6 text-center transition-colors ${
            dragActive ? "border-accent bg-accentMuted/40" : "border-lineStrong bg-surfaceAlt"
          }`}
        >
          <UploadIcon className="w-6 h-6 mx-auto text-inkMuted mb-2" />
          <p className="text-xs text-ink">Drag and drop a camera-trap image here</p>
          <p className="mt-1 text-[11px] text-inkDim">JPG, PNG, BMP, or WEBP (max 15 MB)</p>
          <label className="mt-3 inline-block cursor-pointer rounded-lg border border-lineStrong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surfaceHover focus-within:ring-2 focus-within:ring-accent">
            <span>{file ? "Change Photo" : "Choose Image File"}</span>
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.bmp,.webp,image/*"
              className="sr-only"
              onChange={(e) => handleSelectFile(e.target.files?.[0])}
            />
          </label>
        </div>

        {file && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surfaceAlt px-3 py-2 text-xs">
            <span className="truncate font-mono text-ink">{file.name}</span>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-[11px] text-inkDim">{formatFileSize(file.size)}</span>
              <button
                type="button"
                onClick={clearSelectedFile}
                aria-label="Remove selected image file"
                title="Remove selected file"
                className="rounded p-0.5 text-inkDim hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        <Disclosure
          label="Add location & camera metadata (optional)"
          summary="GPS coordinates, camera ID, event tag"
        >
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="img-lat" className="block text-[11px] text-inkMuted mb-1">
                  Latitude
                </label>
                <input
                  id="img-lat"
                  type="number"
                  step="any"
                  min="-90"
                  max="90"
                  value={latitude}
                  onChange={(e) => setLatitude(e.target.value)}
                  placeholder="15.3173"
                  className="w-full rounded-lg border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="img-lon" className="block text-[11px] text-inkMuted mb-1">
                  Longitude
                </label>
                <input
                  id="img-lon"
                  type="number"
                  step="any"
                  min="-180"
                  max="180"
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value)}
                  placeholder="75.7139"
                  className="w-full rounded-lg border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="img-sensor" className="block text-[11px] text-inkMuted mb-1">
                  Camera ID
                </label>
                <input
                  id="img-sensor"
                  type="text"
                  value={sensorId}
                  onChange={(e) => setSensorId(e.target.value)}
                  placeholder="CAM-DC-04"
                  className="w-full rounded-lg border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="img-event" className="flex items-center gap-1 text-[11px] text-inkMuted mb-1">
                  <span>Event Group ID</span>
                  <InfoTip
                    label="About Event Group ID"
                    text="Share this ID with an audio clip from the same event to combine them later."
                  />
                </label>
                <input
                  id="img-event"
                  type="text"
                  value={eventGroupId}
                  onChange={(e) => setEventGroupId(e.target.value)}
                  placeholder="EVT-2026-01"
                  className="w-full rounded-lg border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
                />
              </div>
            </div>
          </div>
        </Disclosure>

        {analyzing && (
          <div className="space-y-1" role="status" aria-live="polite">
            <div className="flex justify-between text-[11px] text-inkMuted">
              <span>Uploading photo &amp; detecting wildlife...</span>
              <span className="font-mono">{uploadProgress}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surfaceAlt border border-line">
              <div
                className="h-full bg-accent transition-all"
                style={{ width: `${Math.max(5, uploadProgress)}%` }}
              />
            </div>
          </div>
        )}

        {error && <NoticeBanner tone="error" title="Upload Error">{error}</NoticeBanner>}

        <button
          type="submit"
          disabled={analyzing || !file}
          className="w-full rounded-lg border border-accent bg-accent px-4 py-2.5 text-xs font-semibold text-canvas hover:bg-accentHover disabled:opacity-45 disabled:cursor-not-allowed transition-all active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {analyzing ? "Analyzing Image..." : "Analyze Image"}
        </button>
      </form>

      <div className="lg:col-span-7 rounded-xl border border-line bg-surface p-4 space-y-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">2. Detection Preview</h2>
          {result && (
            <div className="flex items-center gap-2">
              <ProvenanceBadge isDemoData={false} isSimulated={result.is_simulated_prediction} />
              <span className="font-mono text-[11px] text-inkDim">{result.observation_code}</span>
            </div>
          )}
        </div>

        {previewUrl ? (
          <div className="relative rounded-lg border border-line bg-canvas overflow-hidden">
            <img
              src={previewUrl}
              alt="Camera-trap preview"
              className="block w-full max-h-[420px] object-contain mx-auto"
            />
            {result?.detections?.some((d) => d.bounding_box) && (
              <svg
                viewBox={`0 0 ${imgWidth} ${imgHeight}`}
                preserveAspectRatio="xMidYMid meet"
                className="pointer-events-none absolute inset-0 h-full w-full"
              >
                {result.detections.map((det) => {
                  if (!det.bounding_box) return null;
                  const { x_min, y_min, x_max, y_max } = det.bounding_box;
                  const strokeColor = det.is_unknown_candidate ? "#E5A93C" : "#52D160";
                  return (
                    <g key={det.detection_id}>
                      <rect
                        x={x_min}
                        y={y_min}
                        width={Math.max(1, x_max - x_min)}
                        height={Math.max(1, y_max - y_min)}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth={Math.max(2, Math.min(imgWidth, imgHeight) * 0.008)}
                      />
                      <rect
                        x={x_min}
                        y={Math.max(0, y_min - 22)}
                        width={Math.max(110, det.predicted_label.length * 7 + 50)}
                        height={20}
                        fill={strokeColor}
                      />
                      <text
                        x={x_min + 5}
                        y={Math.max(14, y_min - 7)}
                        fill="#090D0B"
                        fontSize="12"
                        fontWeight="600"
                        fontFamily="Inter, sans-serif"
                      >
                        {det.predicted_label} {formatConfidence(det.confidence)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-line bg-surfaceAlt p-10 text-center text-xs text-inkMuted space-y-1.5">
            <p className="font-medium text-ink">No photo selected yet</p>
            <p className="max-w-sm mx-auto text-inkDim">
              Select a camera-trap frame on the left to preview it and detect animals with bounding boxes.
            </p>
          </div>
        )}

        {result && (
          <div className="space-y-3">
            {result.is_simulated_prediction && (
              <NoticeBanner tone="warn" title="Prototype Demo Output">
                {result.prediction_notice}
              </NoticeBanner>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surfaceAlt p-3">
              <div className="flex items-center gap-2.5">
                <StatusBadge status={result.status} />
                <span className="text-xs text-inkMuted">
                  {result.detections.length} detection(s)
                  {result.unknown_candidate_count > 0 && ` · ${result.unknown_candidate_count} needs review`}
                </span>
              </div>
              <PriorityBadge
                category={result.priority?.priority_category}
                score={result.priority?.priority_score}
              />
            </div>

            {result.detections.length > 0 ? (
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-lineStrong bg-surfaceAlt text-[11px] uppercase tracking-wider text-inkDim">
                      <th className="py-2 px-3 font-medium">Detected Animal</th>
                      <th className="py-2 px-3 font-medium">Confidence</th>
                      <th className="py-2 px-3 font-medium">Review</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {result.detections.map((det) => (
                      <tr key={det.detection_id} className="hover:bg-surfaceHover">
                        <td className="py-2 px-3 font-medium text-ink">{det.predicted_label}</td>
                        <td className="py-2 px-3 font-mono text-inkMuted">
                          {formatConfidence(det.confidence)}
                        </td>
                        <td className="py-2 px-3 text-[11px]">
                          {det.requires_expert_review ? (
                            <span className="text-[#E5C57B]">Expert review needed</span>
                          ) : (
                            <span className="text-inkDim">Matched</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <NoticeBanner title="No Animals Detected">
                Zero animals detected in this frame (classified as empty background / environmental noise).
              </NoticeBanner>
            )}

            <Disclosure
              label="Technical bounding box & priority details"
              summary={`Model ${result.model_name} · ${result.image_width}×${result.image_height}px`}
            >
              <div className="space-y-2 text-xs text-inkMuted">
                {result.priority?.scoring_explanation && <p>{result.priority.scoring_explanation}</p>}
                {result.detections.map((det) => (
                  <div key={det.detection_id} className="font-mono text-[11px] text-inkDim">
                    {det.predicted_label} ({det.signal_class}): box{" "}
                    {det.bounding_box
                      ? `[${det.bounding_box.x_min}, ${det.bounding_box.y_min}, ${det.bounding_box.x_max}, ${det.bounding_box.y_max}]`
                      : "none"}
                  </div>
                ))}
              </div>
            </Disclosure>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent/35 bg-accentMuted/25 px-3.5 py-2.5 text-xs">
              <span className="text-inkMuted">
                Saved as <strong className="font-mono text-ink">{result.observation_code}</strong>.
              </span>
              <div className="flex flex-wrap items-center gap-3">
                {result.unknown_candidate_count > 0 && (
                  <Link
                    to="/discovery-queue"
                    className="inline-flex items-center gap-1 font-medium text-[#E5C57B] hover:underline"
                  >
                    <span>Review in Discovery Queue</span>
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                )}
                <Link
                  to={`/evidence-inspector?id=${result.observation_id}`}
                  className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
                >
                  <span>Inspect Evidence</span>
                  <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
