import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, X } from "lucide-react";
import { analyzeAudioUpload } from "../services/audioService";
import { extractApiError, resolveMediaUrl } from "../services/api";
import { formatFileSize, validateAudioFile } from "../utils/fileValidation";
import { formatConfidence } from "../utils/formatters";
import { UploadIcon } from "../components/common/Icons";
import { PriorityBadge, ProvenanceBadge, StatusBadge } from "../components/common/StatusBadge";
import { Disclosure, InfoTip, NoticeBanner } from "../components/common/StateViews";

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
    const validationError = validateAudioFile(file) || validateCoordinates();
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
    <div className="snap-section grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Upload form */}
      <form
        onSubmit={handleAnalyze}
        className="lg:col-span-5 rounded-xl border border-line bg-surface p-4 space-y-4 shadow-card self-start"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink">1. Upload Audio</h2>
          <InfoTip
            label="Audio upload tips"
            text="Accepts WAV, MP3, OGG, FLAC, or M4A up to 25 MB. Prototype demo predictions are clearly flagged and require expert confirmation."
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
          <p className="text-xs text-ink">Drag and drop an audio recording here</p>
          <p className="mt-1 text-[11px] text-inkDim">WAV, MP3, OGG, FLAC, or M4A (max 25 MB)</p>
          <label className="mt-3 inline-block cursor-pointer rounded-lg border border-lineStrong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surfaceHover focus-within:ring-2 focus-within:ring-accent">
            <span>{file ? "Change File" : "Choose Audio File"}</span>
            <input
              type="file"
              accept=".wav,.mp3,.ogg,.flac,.m4a,audio/*"
              className="sr-only"
              onChange={(e) => handleSelectFile(e.target.files?.[0])}
            />
          </label>
        </div>

        {file && (
          <div className="rounded-lg border border-line bg-surfaceAlt p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-mono text-ink">{file.name}</span>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono text-[11px] text-inkDim">{formatFileSize(file.size)}</span>
                <button
                  type="button"
                  onClick={clearSelectedFile}
                  aria-label="Remove selected audio file"
                  title="Remove selected file"
                  className="rounded p-0.5 text-inkDim hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            {previewUrl && (
              <audio controls src={previewUrl} className="w-full h-9">
                Your browser does not support audio playback.
              </audio>
            )}
          </div>
        )}

        <Disclosure
          label="Add location & field notes (optional)"
          summary="GPS, sensor ID, event tag"
        >
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="audio-lat" className="block text-[11px] text-inkMuted mb-1">
                  Latitude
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
                  className="w-full rounded-lg border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="audio-lon" className="block text-[11px] text-inkMuted mb-1">
                  Longitude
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
                  className="w-full rounded-lg border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="audio-sensor" className="block text-[11px] text-inkMuted mb-1">
                  Sensor ID
                </label>
                <input
                  id="audio-sensor"
                  type="text"
                  value={sensorId}
                  onChange={(e) => setSensorId(e.target.value)}
                  placeholder="NODE-WG-01"
                  className="w-full rounded-lg border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="audio-event" className="flex items-center gap-1 text-[11px] text-inkMuted mb-1">
                  <span>Event Group ID</span>
                  <InfoTip
                    label="About Event Group ID"
                    text="Share one ID with a camera-trap photo from the same event to combine them later."
                  />
                </label>
                <input
                  id="audio-event"
                  type="text"
                  value={eventGroupId}
                  onChange={(e) => setEventGroupId(e.target.value)}
                  placeholder="EVT-2026-01"
                  className="w-full rounded-lg border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="audio-notes" className="block text-[11px] text-inkMuted mb-1">
                Field Notes
              </label>
              <textarea
                id="audio-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Weather, canopy height, or observation notes."
                className="w-full rounded-lg border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
              />
            </div>
          </div>
        </Disclosure>

        {analyzing && (
          <div className="space-y-1" role="status" aria-live="polite">
            <div className="flex justify-between text-[11px] text-inkMuted">
              <span>Analyzing recording &amp; generating spectrogram...</span>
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
          {analyzing ? "Analyzing Audio..." : "Analyze Audio"}
        </button>
      </form>

      {/* Results pane */}
      <div className="lg:col-span-7 rounded-xl border border-line bg-surface p-4 space-y-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">2. Analysis Summary</h2>
          {result && (
            <div className="flex items-center gap-2">
              <ProvenanceBadge isDemoData={false} isSimulated={result.is_simulated_prediction} />
              <span className="font-mono text-[11px] text-inkDim">{result.observation_code}</span>
            </div>
          )}
        </div>

        {!result ? (
          <div className="rounded-lg border border-line bg-surfaceAlt p-10 text-center text-xs text-inkMuted space-y-1.5">
            <p className="font-medium text-ink">No recording analyzed yet</p>
            <p className="max-w-sm mx-auto text-inkDim">
              Choose an audio file and click <strong className="text-inkMuted">Analyze Audio</strong> to identify wildlife calls and view the sound spectrogram.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {result.is_simulated_prediction && (
              <NoticeBanner tone="warn" title="Prototype Demo Output">
                {result.prediction_notice}
              </NoticeBanner>
            )}

            {/* Primary 3-card outcome */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg border border-line bg-surfaceAlt p-3">
                <div className="text-[11px] text-inkDim">Top Identification</div>
                <div className="mt-1 text-sm font-semibold text-ink">{result.predicted_species}</div>
              </div>
              <div className="rounded-lg border border-line bg-surfaceAlt p-3">
                <div className="flex items-center gap-1 text-[11px] text-inkDim">
                  <span>Confidence</span>
                  <InfoTip
                    label="About Confidence"
                    text="Model certainty (0-100%). Wildlife signals below 60% are flagged as unidentified candidates for review."
                  />
                </div>
                <div className="mt-1 font-mono text-lg text-ink">
                  {formatConfidence(result.confidence)}
                </div>
              </div>
              <div className="rounded-lg border border-line bg-surfaceAlt p-3">
                <div className="flex items-center gap-1 text-[11px] text-inkDim">
                  <span>Result Category</span>
                  <InfoTip
                    label="About Result Category"
                    text="Separates known species matches, unidentified wildlife calls, and background noise."
                  />
                </div>
                <div className="mt-1.5">
                  <StatusBadge status={result.status} />
                </div>
              </div>
            </div>

            {/* Spectrogram */}
            <div className="rounded-lg border border-line bg-surfaceAlt p-3 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-medium text-ink">
                  <span>Sound Spectrogram</span>
                  <InfoTip
                    label="About Spectrogram"
                    text="Shows pitch (vertical) over time (horizontal). Brighter regions indicate louder animal calls."
                  />
                </div>
                <PriorityBadge
                  category={result.priority?.priority_category}
                  score={result.priority?.priority_score}
                />
              </div>
              {spectrogramUrl ? (
                <img
                  src={spectrogramUrl}
                  alt={`Spectrogram for ${result.observation_code}`}
                  loading="lazy"
                  decoding="async"
                  className="w-full rounded border border-line bg-canvas"
                />
              ) : (
                <div className="text-xs text-inkMuted py-3">
                  No spectrogram image was returned for this file.
                </div>
              )}
            </div>

            {/* Progressive Disclosure: Technical metrics, alternatives, priority details */}
            <Disclosure
              label="Technical acoustic metrics & alternative predictions"
              summary={`${result.alternative_predictions?.length || 0} alternatives · model ${result.model_name}`}
            >
              <div className="space-y-3">
                <div className="text-xs text-inkMuted">
                  Signal class: <span className="font-mono text-ink">{result.signal_class}</span> ·
                  Expert review needed:{" "}
                  <span className="font-mono text-ink">{result.requires_expert_review ? "Yes" : "No"}</span>
                  {result.priority?.scoring_explanation && (
                    <p className="mt-1 text-[11px] text-inkDim">{result.priority.scoring_explanation}</p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-lg border border-line bg-surface p-3">
                    <div className="text-xs font-medium text-ink mb-2">Alternative Matches</div>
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
                      <div className="text-xs text-inkDim">No alternative matches returned.</div>
                    )}
                  </div>

                  <div className="rounded-lg border border-line bg-surface p-3">
                    <div className="text-xs font-medium text-ink mb-2">Acoustic Measurements</div>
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
            </Disclosure>

            {/* Clear Next Step */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent/35 bg-accentMuted/25 px-3.5 py-2.5 text-xs">
              <span className="text-inkMuted">
                Saved as <strong className="font-mono text-ink">{result.observation_code}</strong>.
              </span>
              <div className="flex flex-wrap items-center gap-3">
                {result.is_unknown_candidate && (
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
