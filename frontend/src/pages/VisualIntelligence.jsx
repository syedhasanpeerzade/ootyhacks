import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { analyzeImageUpload } from "../services/visualService";
import { extractApiError } from "../services/api";
import { formatFileSize, validateImageFile } from "../utils/fileValidation";
import { formatConfidence } from "../utils/formatters";
import { UploadIcon } from "../components/common/Icons";
import { PriorityBadge, StatusBadge } from "../components/common/StatusBadge";
import { NoticeBanner } from "../components/common/StateViews";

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

  const handleAnalyze = async (event) => {
    event.preventDefault();
    const validationError = validateImageFile(file);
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
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-5"
    >
      <NoticeBanner title="Model Notice">
        Camera-trap analysis connects to <code className="font-mono text-ink">POST /images/analyze</code>.
        Bounding boxes render directly from coordinates returned by the backend detector.
      </NoticeBanner>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <motion.form
          initial={{ opacity: 0, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.12 }}
          transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
          onSubmit={handleAnalyze}
          className="lg:col-span-5 border border-line bg-surface p-4 space-y-4"
        >
          <h2 className="text-xs font-semibold uppercase tracking-wider text-ink">
            Upload Camera-Trap Image
          </h2>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`border border-dashed p-6 text-center transition-colors ${
              dragActive ? "border-accent bg-accentMuted/40" : "border-lineStrong bg-surfaceAlt"
            }`}
          >
            <UploadIcon className="w-6 h-6 mx-auto text-inkMuted mb-2" />
            <p className="text-xs text-ink">Drag and drop a camera-trap image here</p>
            <p className="mt-1 text-[11px] text-inkDim">
              JPG, JPEG, PNG, BMP, or WEBP (max 15 MB client guard)
            </p>
            <label className="mt-3 inline-block cursor-pointer border border-lineStrong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surfaceHover">
              <span>Select Image File</span>
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.bmp,.webp,image/*"
                className="sr-only"
                onChange={(e) => handleSelectFile(e.target.files?.[0])}
              />
            </label>
          </div>

          {file && (
            <div className="flex items-center justify-between border border-line bg-surfaceAlt px-3 py-2 text-xs">
              <span className="truncate font-mono text-ink">{file.name}</span>
              <span className="shrink-0 font-mono text-[11px] text-inkDim">
                {formatFileSize(file.size)}
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="img-lat" className="block text-[11px] text-inkMuted mb-1">
                Latitude (optional)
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
                className="w-full border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="img-lon" className="block text-[11px] text-inkMuted mb-1">
                Longitude (optional)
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
                className="w-full border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="img-sensor" className="block text-[11px] text-inkMuted mb-1">
                Camera ID (optional)
              </label>
              <input
                id="img-sensor"
                type="text"
                value={sensorId}
                onChange={(e) => setSensorId(e.target.value)}
                placeholder="CAM-DC-04"
                className="w-full border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="img-event" className="block text-[11px] text-inkMuted mb-1">
                Event Group ID (optional)
              </label>
              <input
                id="img-event"
                type="text"
                value={eventGroupId}
                onChange={(e) => setEventGroupId(e.target.value)}
                placeholder="EVT-2026-01"
                className="w-full border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          {analyzing && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-inkMuted">
                <span>Uploading and detecting animals...</span>
                <span className="font-mono">{uploadProgress}%</span>
              </div>
              <div className="h-1.5 w-full bg-surfaceAlt border border-line">
                <div
                  className="h-full bg-accent transition-all"
                  style={{ width: `${Math.max(5, uploadProgress)}%` }}
                />
              </div>
            </div>
          )}

          {error && <NoticeBanner tone="error" title="Error">{error}</NoticeBanner>}

          <button
            type="submit"
            disabled={analyzing || !file}
            className="w-full border border-accent bg-accent px-4 py-2 text-xs font-semibold text-canvas hover:bg-accentHover disabled:opacity-45 disabled:cursor-not-allowed transition-all active:scale-[0.985]"
          >
            {analyzing ? "Analyzing Image..." : "Analyze Image"}
          </button>
        </motion.form>

        <motion.div
          initial={{ opacity: 0, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.12 }}
          transition={{ duration: 0.38, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
          className="lg:col-span-7 border border-line bg-surface p-4 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-ink">
              Preview &amp; Detection Overlay
            </h2>
            {result?.observation_code && (
              <span className="font-mono text-[11px] text-inkDim">{result.observation_code}</span>
            )}
          </div>

          {previewUrl ? (
            <div className="relative border border-line bg-canvas overflow-hidden">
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
                    const strokeColor = det.is_unknown_candidate ? "#B58A3A" : "#2D8A68";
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
                          fill="#0B1210"
                          fontSize="12"
                          fontWeight="600"
                          fontFamily="IBM Plex Sans, sans-serif"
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
            <div className="border border-line bg-surfaceAlt p-10 text-center text-xs text-inkMuted">
              Select a camera-trap image to preview it and inspect returned bounding boxes.
            </div>
          )}

          {result && (
            <div className="space-y-3">
              {result.is_simulated_prediction && (
                <NoticeBanner tone="warn" title="Simulated Demo Output">
                  {result.prediction_notice}
                </NoticeBanner>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border border-line bg-surfaceAlt p-3">
                <div className="flex items-center gap-2.5">
                  <StatusBadge status={result.status} />
                  <span className="text-xs text-inkMuted">
                    {result.detections.length} detection(s), {result.unknown_candidate_count} unknown candidate(s)
                  </span>
                </div>
                <PriorityBadge
                  category={result.priority?.priority_category}
                  score={result.priority?.priority_score}
                />
              </div>

              {result.detections.length > 0 ? (
                <div className="overflow-x-auto border border-line">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-lineStrong bg-surfaceAlt text-[11px] uppercase tracking-wider text-inkDim">
                        <th className="py-2 px-3 font-medium">Label</th>
                        <th className="py-2 px-3 font-medium">Confidence</th>
                        <th className="py-2 px-3 font-medium">Signal</th>
                        <th className="py-2 px-3 font-medium">Bounding Box</th>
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
                          <td className="py-2 px-3 font-mono text-[11px] text-inkMuted">
                            {det.signal_class}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-inkDim">
                            {det.bounding_box
                              ? `[${det.bounding_box.x_min}, ${det.bounding_box.y_min}, ${det.bounding_box.x_max}, ${det.bounding_box.y_max}]`
                              : "None"}
                          </td>
                          <td className="py-2 px-3 text-[11px]">
                            {det.requires_expert_review ? (
                              <span className="text-[#E5C57B]">Required</span>
                            ) : (
                              <span className="text-inkDim">No</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <NoticeBanner title="No Animals Detected">
                  The detector returned zero detections for this frame (classified as environmental noise or empty background).
                </NoticeBanner>
              )}
            </div>
          )}
        </motion.div>
      </div>
    </motion.div>
  );
}
