import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { fetchObservations, fuseObservations, peekEvidenceCache } from "../services/observationService";
import { extractApiError, resolveMediaUrl } from "../services/api";
import { formatConfidence, formatCoordinates, formatDateTime, humanizeLabel } from "../utils/formatters";
import { PriorityBadge, ProvenanceBadge, StatusBadge } from "../components/common/StatusBadge";
import {
  Disclosure,
  EmptyState,
  ErrorState,
  InfoTip,
  LoadingState,
  NoticeBanner,
  PageHelp
} from "../components/common/StateViews";
import { SmoothScrollSection } from "../components/common/SmoothScrollSection";

export default function EvidenceInspector() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const [initialCache] = useState(() => peekEvidenceCache());
  const [observations, setObservations] = useState(() =>
    Array.isArray(initialCache) ? initialCache : []
  );
  const [selectedId, setSelectedId] = useState(() => {
    const paramId = searchParams.get("id");
    if (paramId) return paramId;
    return Array.isArray(initialCache) && initialCache.length ? String(initialCache[0].id) : "";
  });
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState(null);

  const [audioObsId, setAudioObsId] = useState("");
  const [imageObsId, setImageObsId] = useState("");
  const [fusionResult, setFusionResult] = useState(null);
  const [fusionError, setFusionError] = useState(null);
  const [fusing, setFusing] = useState(false);

  const loadData = useCallback(async (forceRefresh = false) => {
    if (!peekEvidenceCache() || forceRefresh) {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await fetchObservations({ limit: 150 }, forceRefresh ? { forceRefresh: true } : undefined);
      const list = Array.isArray(data) ? data : [];
      setObservations(list);
      if (!selectedIdRef.current && list.length) {
        setSelectedId(String(list[0].id));
      }
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const paramId = searchParams.get("id");
    if (paramId && paramId !== selectedIdRef.current) {
      setSelectedId(paramId);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!initialCache) {
      loadData();
    }
  }, [initialCache, loadData]);

  useEffect(() => {
    if (loading) return;
    if (location.hash === "#fusion") {
      const el = document.getElementById("fusion");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [loading, location.hash]);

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
      setSelectedId(String(res.fused_observation_id));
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
    <div className="space-y-5">
      <div className="snap-section space-y-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Evidence Inspector</h1>
          <p className="mt-1 text-xs text-inkMuted">
            Pick an observation to review what the AI detected, inspect attached audio or images, and see why it was prioritized.
          </p>
        </div>
        <PageHelp featureKey="evidenceInspector" />
      </div>

      <div className="snap-section grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Selector list */}
        <div
          aria-label="Observation list"
          className="xl:col-span-4 rounded-xl border border-line bg-surface p-3 shadow-card max-h-[640px] overflow-y-auto space-y-1.5"
        >
          {observations.length === 0 ? (
            <EmptyState title="No observations found" description="Upload audio or images in Validation Lab first." />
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
                  className={`w-full rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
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
                    <span>Priority {Number(obs.priority_score || 0).toFixed(0)}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Detail view */}
        <div className="xl:col-span-8 space-y-4">
          {selected ? (
            <div className="rounded-xl border border-line bg-surface p-5 shadow-card space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-accent">{selected.observation_code}</span>
                    <ProvenanceBadge
                      isDemoData={selected.is_demo_data}
                      isSimulated={selected.is_simulated_prediction}
                    />
                  </div>
                  <h2 className="mt-1 text-lg font-semibold text-ink">
                    {selected.primary_species_name ||
                      selected.detections?.[0]?.predicted_label ||
                      humanizeLabel(selected.status)}
                  </h2>
                  <p className="text-[11px] text-inkDim mt-0.5">
                    {selected.habitat_name || "Unassigned habitat"} ·{" "}
                    {formatCoordinates(selected.latitude, selected.longitude)} ·{" "}
                    {formatDateTime(selected.observed_at)}
                    {selected.event_group_id && ` · Event: ${selected.event_group_id}`}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={selected.status} />
                  <PriorityBadge category={selected.priority_category} score={selected.priority_score} />
                </div>
              </div>

              {selected.priority_explanation && (
                <p className="rounded-lg border border-line bg-surfaceAlt px-3.5 py-2.5 text-xs text-inkMuted leading-relaxed">
                  {selected.priority_explanation}
                </p>
              )}

              {selected.media_files?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-inkMuted">
                    Recorded Evidence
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
                            <img src={url} alt={m.original_filename} loading="lazy" decoding="async" className="w-full rounded border border-line" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {selected.priority_factors && (
                <Disclosure
                  label="Priority score breakdown (4 weighted factors)"
                  summary={`Score ${Number(selected.priority_score || 0).toFixed(0)} / 100`}
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {Object.entries(selected.priority_factors).map(([key, factor]) => (
                      <div key={key} className="rounded-lg border border-line bg-surface p-3 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-ink">{humanizeLabel(key)}</span>
                          <span className="font-mono text-accent">
                            +{Number(factor.weighted_contribution || 0).toFixed(1)} / {factor.weight}
                          </span>
                        </div>
                        <p className="text-[11px] text-inkMuted leading-relaxed">{factor.note}</p>
                      </div>
                    ))}
                  </div>
                </Disclosure>
              )}
            </div>
          ) : (
            <EmptyState title="Select an observation to inspect its evidence" />
          )}

          {/* Progressive Disclosure for Cross-Modal Fusion */}
          <SmoothScrollSection snap id="fusion" className="scroll-mt-20">
            <Disclosure
              label="Pair audio & image from the same event (Cross-Modal Fusion)"
              summary="Combine matching detections"
              defaultOpen={Boolean(fusionResult || fusionError || location.hash === "#fusion")}
            >
            <form onSubmit={handleFuse} className="space-y-3">
              <div className="flex items-center gap-1.5 text-xs text-inkMuted">
                <span>
                  Pairs one audio clip and one camera-trap photo captured within 30 minutes &amp; 250 m (or sharing an Event Group ID).
                </span>
                <InfoTip
                  label="About Evidence Fusion"
                  text="Unrelated recordings and images are rejected automatically so confidence is never artificially inflated."
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  aria-label="Select audio observation for fusion"
                  value={audioObsId}
                  onChange={(e) => setAudioObsId(e.target.value)}
                  required
                  className="rounded-lg border border-lineStrong bg-canvas px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                >
                  <option value="">Select Audio...</option>
                  {audioOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.observation_code} ({o.event_group_id || "no event ID"})
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Select image observation for fusion"
                  value={imageObsId}
                  onChange={(e) => setImageObsId(e.target.value)}
                  required
                  className="rounded-lg border border-lineStrong bg-canvas px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                >
                  <option value="">Select Photo...</option>
                  {imageOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.observation_code} ({o.event_group_id || "no event ID"})
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={fusing || !audioObsId || !imageObsId}
                  className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-canvas hover:bg-accentHover disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {fusing ? "Pairing..." : "Combine Evidence"}
                </button>
              </div>
              {fusionError && <NoticeBanner tone="error" title="Cannot Pair">{fusionError}</NoticeBanner>}
              {fusionResult && (
                <NoticeBanner tone="info" title="Paired Successfully" onDismiss={() => setFusionResult(null)}>
                  Created <strong className="font-mono text-ink">{fusionResult.fused_observation_code}</strong> · Agreement:{" "}
                  <strong className="text-ink">{fusionResult.agreement}</strong> · Combined confidence:{" "}
                  <strong className="text-ink">{formatConfidence(fusionResult.combined_confidence)}</strong>.
                </NoticeBanner>
              )}
            </form>
            </Disclosure>
          </SmoothScrollSection>
        </div>
      </div>
    </div>
  );
}
