import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { fetchObservations, fuseObservations } from "../services/observationService";
import { extractApiError, resolveMediaUrl } from "../services/api";
import { formatConfidence, formatCoordinates, formatDateTime, humanizeLabel } from "../utils/formatters";
import { PriorityBadge, StatusBadge } from "../components/common/StatusBadge";
import { EmptyState, ErrorState, LoadingState, NoticeBanner } from "../components/common/StateViews";

export default function EvidenceInspector() {
  const shouldReduceMotion = useReducedMotion();
  const [searchParams] = useSearchParams();
  const [observations, setObservations] = useState([]);
  const [selectedId, setSelectedId] = useState(searchParams.get("id") || "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [audioObsId, setAudioObsId] = useState("");
  const [imageObsId, setImageObsId] = useState("");
  const [fusionResult, setFusionResult] = useState(null);
  const [fusionError, setFusionError] = useState(null);
  const [fusing, setFusing] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchObservations({ limit: 150 });
      const list = Array.isArray(data) ? data : [];
      setObservations(list);
      if (!selectedId && list.length) {
        setSelectedId(String(list[0].id));
      }
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selected = observations.find((o) => String(o.id) === String(selectedId)) || null;
  const audioOptions = observations.filter((o) => o.observation_type === "audio");
  const imageOptions = observations.filter((o) => o.observation_type === "image");

  const handleFuse = async (e) => {
    e.preventDefault();
    if (!audioObsId || !imageObsId) return;
    setFusing(true);
    setFusionError(null);
    setFusionResult(null);
    try {
      const res = await fuseObservations({
        audio_observation_id: Number(audioObsId),
        image_observation_id: Number(imageObsId),
        max_time_diff_minutes: 30,
        max_distance_meters: 250,
        require_matching_metadata: true
      });
      setFusionResult(res);
      await loadData();
    } catch (err) {
      setFusionError(extractApiError(err, "Evidence fusion rejected."));
    } finally {
      setFusing(false);
    }
  };

  if (loading) return <LoadingState label="Loading evidence records..." />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-5"
    >
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Evidence Inspector</h1>
        <p className="mt-1 text-xs text-inkMuted">
          Inspect model detections, priority factor weights, attached media, and pair audio with image evidence when metadata matches.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Selector list */}
        <div className="xl:col-span-4 rounded-xl border border-line bg-surface p-3 shadow-card max-h-[640px] overflow-y-auto space-y-1.5">
          {observations.length === 0 ? (
            <EmptyState title="No observations found" />
          ) : (
            observations.map((obs) => {
              const active = String(obs.id) === String(selectedId);
              const lbl =
                obs.primary_species_name ||
                obs.detections?.[0]?.predicted_label ||
                humanizeLabel(obs.status);
              return (
                <button
                  key={obs.id}
                  type="button"
                  onClick={() => setSelectedId(String(obs.id))}
                  className={`w-full rounded-lg border p-3 text-left transition-colors ${
                    active
                      ? "border-accent/60 bg-accentMuted/40"
                      : "border-transparent bg-surfaceAlt hover:border-lineStrong"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-accent">{obs.observation_code}</span>
                    <span className="text-[10px] uppercase text-inkDim">{obs.observation_type}</span>
                  </div>
                  <div className="mt-1 truncate text-xs font-medium text-ink">{lbl}</div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-inkMuted">
                    <span>{formatConfidence(obs.overall_confidence)}</span>
                    <span>P: {Number(obs.priority_score || 0).toFixed(0)}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Detail view */}
        <div className="xl:col-span-8 space-y-4">
          {selected ? (
            <motion.div
              key={selected.id}
              initial={{ opacity: 0, y: 12, scale: 0.988 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: "spring", stiffness: 250, damping: 26, mass: 0.65 }}
              className="rounded-xl border border-line bg-surface p-5 shadow-card space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
                <div>
                  <div className="font-mono text-xs text-accent">{selected.observation_code}</div>
                  <h2 className="mt-0.5 text-lg font-semibold text-ink">
                    {selected.primary_species_name ||
                      selected.detections?.[0]?.predicted_label ||
                      humanizeLabel(selected.status)}
                  </h2>
                  <p className="text-[11px] text-inkDim mt-0.5">
                    {selected.habitat_name || "Unassigned habitat"} ·{" "}
                    {formatCoordinates(selected.latitude, selected.longitude)} ·{" "}
                    {formatDateTime(selected.observed_at)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={selected.status} />
                  <PriorityBadge category={selected.priority_category} score={selected.priority_score} />
                </div>
              </div>

              {selected.priority_factors && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-inkMuted mb-2.5">
                    Priority Factor Breakdown
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {Object.entries(selected.priority_factors).map(([key, factor], idx) => (
                      <motion.div
                        key={key}
                        initial={{ opacity: 0, y: 10, scale: 0.985 }}
                        whileInView={{ opacity: 1, y: 0, scale: 1 }}
                        viewport={{ once: true, amount: 0.15 }}
                        transition={{ type: "spring", stiffness: 250, damping: 25, mass: 0.65, delay: idx * 0.045 }}
                        whileHover={shouldReduceMotion ? undefined : { y: -2, scale: 1.008 }}
                        className="rounded-lg border border-line bg-surfaceAlt p-3 space-y-1 transition-colors hover:border-lineStrong"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-ink">{humanizeLabel(key)}</span>
                          <span className="font-mono text-accent">
                            +{Number(factor.weighted_contribution || 0).toFixed(1)} / {factor.weight}
                          </span>
                        </div>
                        <p className="text-[11px] text-inkMuted leading-relaxed">{factor.note}</p>
                      </motion.div>
                    ))}
                  </div>
                </div>
              )}

              {selected.media_files?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-inkMuted">
                    Attached Evidence Media
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {selected.media_files.map((m) => {
                      const url = resolveMediaUrl(m.public_url);
                      if (!url) return null;
                      return (
                        <div key={m.id} className="rounded-lg border border-line bg-surfaceAlt p-2.5">
                          <div className="mb-1.5 text-[10px] font-mono uppercase text-inkDim">
                            {m.media_type} · {m.original_filename}
                          </div>
                          {m.media_type === "audio" ? (
                            <audio controls src={url} className="w-full h-9" />
                          ) : (
                            <img src={url} alt={m.original_filename} className="w-full rounded border border-line" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </motion.div>
          ) : (
            <EmptyState title="Select an observation to inspect its evidence" />
          )}

          {/* Cross-Modal Evidence Fusion */}
          <motion.form
            initial={{ opacity: 0, y: 14, scale: 0.988 }}
            whileInView={{ opacity: 1, y: 0, scale: 1 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ type: "spring", stiffness: 230, damping: 26, mass: 0.7 }}
            onSubmit={handleFuse}
            className="rounded-xl border border-line bg-surface p-5 shadow-card space-y-3"
          >
            <h2 className="text-sm font-semibold text-ink">Cross-Modal Evidence Fusion</h2>
            <p className="text-xs text-inkMuted">
              Combine an audio recording and camera-trap image via{" "}
              <code className="font-mono text-accent">POST /observations/fuse</code>. Unrelated events are rejected by the backend.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={audioObsId}
                onChange={(e) => setAudioObsId(e.target.value)}
                required
                className="rounded-lg border border-lineStrong bg-canvas px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
              >
                <option value="">Select Audio Observation...</option>
                {audioOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.observation_code} ({o.event_group_id || "no group"})
                  </option>
                ))}
              </select>
              <select
                value={imageObsId}
                onChange={(e) => setImageObsId(e.target.value)}
                required
                className="rounded-lg border border-lineStrong bg-canvas px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
              >
                <option value="">Select Image Observation...</option>
                {imageOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.observation_code} ({o.event_group_id || "no group"})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={fusing || !audioObsId || !imageObsId}
                className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-canvas hover:bg-accentHover disabled:opacity-45 transition-transform active:scale-[0.985]"
              >
                {fusing ? "Fusing..." : "Fuse Evidence"}
              </button>
            </div>
            {fusionError && <NoticeBanner tone="error" title="Fusion Rejected">{fusionError}</NoticeBanner>}
            {fusionResult && (
              <NoticeBanner tone="info" title="Fusion Created">
                Created {fusionResult.fused_observation_code} | Agreement:{" "}
                <strong className="text-ink">{fusionResult.agreement}</strong> | Combined confidence:{" "}
                <strong className="text-ink">{formatConfidence(fusionResult.combined_confidence)}</strong> (
                {fusionResult.combined_confidence_method}).
              </NoticeBanner>
            )}
          </motion.form>
        </div>
      </div>
    </motion.div>
  );
}
