import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { analyzeAudioUpload } from "../services/audioService";
import { extractApiError, resolveMediaUrl } from "../services/api";
import { formatFileSize, validateAudioFile } from "../utils/fileValidation";
import { formatConfidence } from "../utils/formatters";
import { UploadIcon } from "../components/common/Icons";
import { PriorityBadge, StatusBadge } from "../components/common/StatusBadge";
import { NoticeBanner } from "../components/common/StateViews";

export default function AudioIntelligence() {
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
  const [notes, setNotes] = useState("");

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleSelectFile = (selected) => {
    setError(null);
    setResult(null);
    setUploadProgress(0);
    const validationError = validateAudioFile(selected);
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
    const validationError = validateAudioFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }
    setAnalyzing(true);
    setError(null);
    setUploadProgress(0);
    try {
      const data = await analyzeAudioUpload(
        file,
        {
          latitude,
          longitude,
          source_sensor_id: sensorId,
          event_group_id: eventGroupId,
          notes
        },
        setUploadProgress
      );
      setResult(data);
    } catch (err) {
      setError(extractApiError(err, "Audio analysis failed."));
    } finally {
      setAnalyzing(false);
    }
  };

  const spectrogramUrl = result?.spectrogram_url ? resolveMediaUrl(result.spectrogram_url) : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-5"
    >
      <NoticeBanner title="Model Notice">
        Audio analysis connects to <code className="font-mono text-ink">POST /audio/analyze</code>.
        Any simulated demo adapter outputs are explicitly flagged in the result card.
      </NoticeBanner>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Upload form */}
        <motion.form
          initial={{ opacity: 0, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.12 }}
          transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
          onSubmit={handleAnalyze}
          className="lg:col-span-5 border border-line bg-surface p-4 space-y-4"
        >
          <h2 className="text-xs font-semibold uppercase tracking-wider text-ink">
            Upload Wildlife Audio Recording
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
            <p className="text-xs text-ink">Drag and drop an audio file here</p>
            <p className="mt-1 text-[11px] text-inkDim">
              WAV, MP3, OGG, FLAC, or M4A (max 25 MB client guard)
            </p>
            <label className="mt-3 inline-block cursor-pointer border border-lineStrong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surfaceHover">
              <span>Select Audio File</span>
              <input
                type="file"
                accept=".wav,.mp3,.ogg,.flac,.m4a,audio/*"
                className="sr-only"
                onChange={(e) => handleSelectFile(e.target.files?.[0])}
              />
            </label>
          </div>

          {file && (
            <div className="border border-line bg-surfaceAlt p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-mono text-ink">{file.name}</span>
                <span className="shrink-0 font-mono text-[11px] text-inkDim">
                  {formatFileSize(file.size)}
                </span>
              </div>
              {previewUrl && (
                <audio controls src={previewUrl} className="w-full h-9">
                  Your browser does not support audio playback.
                </audio>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="audio-lat" className="block text-[11px] text-inkMuted mb-1">
                Latitude (optional)
              </label>
              <input
                id="audio-lat"
                type="number"
                step="any"
                min="-90"
                max="90"
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
                placeholder="11.6854"
                className="w-full border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="audio-lon" className="block text-[11px] text-inkMuted mb-1">
                Longitude (optional)
              </label>
              <input
                id="audio-lon"
                type="number"
                step="any"
                min="-180"
                max="180"
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
                placeholder="76.1320"
                className="w-full border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="audio-sensor" className="block text-[11px] text-inkMuted mb-1">
                Sensor ID (optional)
              </label>
              <input
                id="audio-sensor"
                type="text"
                value={sensorId}
                onChange={(e) => setSensorId(e.target.value)}
                placeholder="NODE-WG-01"
                className="w-full border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="audio-event" className="block text-[11px] text-inkMuted mb-1">
                Event Group ID (optional)
              </label>
              <input
                id="audio-event"
                type="text"
                value={eventGroupId}
                onChange={(e) => setEventGroupId(e.target.value)}
                placeholder="EVT-2026-01"
                className="w-full border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="audio-notes" className="block text-[11px] text-inkMuted mb-1">
              Field Notes (optional)
            </label>
            <textarea
              id="audio-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Weather conditions, canopy height, or context."
              className="w-full border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
            />
          </div>

          {analyzing && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-inkMuted">
                <span>Uploading and analyzing recording...</span>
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
            {analyzing ? "Analyzing Audio..." : "Analyze Audio"}
          </button>
        </motion.form>

        {/* Results pane */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.12 }}
          transition={{ duration: 0.38, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
          className="lg:col-span-7 border border-line bg-surface p-4 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-ink">
              Analysis Results
            </h2>
            {result?.observation_code && (
              <span className="font-mono text-[11px] text-inkDim">{result.observation_code}</span>
            )}
          </div>

          {!result ? (
            <div className="border border-line bg-surfaceAlt p-10 text-center text-xs text-inkMuted">
              Upload an audio file and run analysis to inspect species prediction, signal classification,
              and spectrogram output from the backend.
            </div>
          ) : (
            <div className="space-y-4">
              {result.is_simulated_prediction && (
                <NoticeBanner tone="warn" title="Simulated Demo Output">
                  {result.prediction_notice}
                </NoticeBanner>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="border border-line bg-surfaceAlt p-3">
                  <div className="text-[11px] uppercase tracking-wider text-inkDim">Prediction</div>
                  <div className="mt-1 text-sm font-semibold text-ink">{result.predicted_species}</div>
                </div>
                <div className="border border-line bg-surfaceAlt p-3">
                  <div className="text-[11px] uppercase tracking-wider text-inkDim">Confidence</div>
                  <div className="mt-1 font-mono text-lg text-ink">
                    {formatConfidence(result.confidence)}
                  </div>
                </div>
                <div className="border border-line bg-surfaceAlt p-3">
                  <div className="text-[11px] uppercase tracking-wider text-inkDim">Classification</div>
                  <div className="mt-1.5">
                    <StatusBadge status={result.status} />
                  </div>
                </div>
              </div>

              <div className="border border-line bg-surfaceAlt p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink">Signal &amp; Priority Assessment</span>
                  <PriorityBadge
                    category={result.priority?.priority_category}
                    score={result.priority?.priority_score}
                  />
                </div>
                <div className="text-xs text-inkMuted">
                  Signal class: <span className="font-mono text-ink">{result.signal_class}</span> |
                  Model: <span className="font-mono text-ink">{result.model_name}</span> |
                  Expert review required:{" "}
                  <span className="font-mono text-ink">{result.requires_expert_review ? "Yes" : "No"}</span>
                </div>
                <p className="text-[11px] text-inkMuted leading-relaxed">
                  {result.priority?.scoring_explanation}
                </p>
              </div>

              {/* Spectrogram */}
              <div className="border border-line bg-surfaceAlt p-3 space-y-2">
                <div className="text-xs font-medium text-ink">Generated Spectrogram</div>
                {spectrogramUrl ? (
                  <img
                    src={spectrogramUrl}
                    alt={`Spectrogram for ${result.observation_code}`}
                    className="w-full border border-line bg-canvas"
                  />
                ) : (
                  <div className="text-xs text-inkMuted py-4">
                    No spectrogram image was returned by the backend for this file.
                  </div>
                )}
              </div>

              {/* Alternatives + Audio Features */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="border border-line bg-surfaceAlt p-3">
                  <div className="text-xs font-medium text-ink mb-2">Alternative Predictions</div>
                  {result.alternative_predictions?.length ? (
                    <ul className="space-y-1.5 text-xs">
                      {result.alternative_predictions.map((alt) => (
                        <li key={alt.label} className="flex justify-between gap-2">
                          <span className="text-inkMuted">{alt.label}</span>
                          <span className="font-mono text-ink">{formatConfidence(alt.confidence)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="text-xs text-inkDim">No alternative predictions returned.</div>
                  )}
                </div>

                <div className="border border-line bg-surfaceAlt p-3">
                  <div className="text-xs font-medium text-ink mb-2">Extracted Acoustic Features</div>
                  <dl className="space-y-1 text-xs">
                    {Object.entries(result.audio_features || {})
                      .filter(([, val]) => val !== null && !Array.isArray(val))
                      .map(([key, val]) => (
                        <div key={key} className="flex justify-between gap-2">
                          <dt className="text-inkDim font-mono text-[11px]">{key}</dt>
                          <dd className="text-ink font-mono text-[11px]">{String(val)}</dd>
                        </div>
                      ))}
                  </dl>
                </div>
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </motion.div>
  );
}
