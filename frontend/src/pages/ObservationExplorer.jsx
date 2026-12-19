import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { fetchObservations } from "../services/observationService";
import { extractApiError, resolveMediaUrl } from "../services/api";
import { formatConfidence, formatCoordinates, formatDateTime, humanizeLabel } from "../utils/formatters";
import { PriorityBadge, StatusBadge } from "../components/common/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "../components/common/StateViews";

export default function ObservationExplorer() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(null);

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [minConf, setMinConf] = useState(0);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchObservations({ limit: 200 });
      setRows(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((obs) => {
      if (typeFilter !== "all" && obs.observation_type !== typeFilter) return false;
      if (statusFilter !== "all" && obs.status !== statusFilter) return false;
      const confPct = obs.overall_confidence !== null && obs.overall_confidence !== undefined
        ? Number(obs.overall_confidence) * 100
        : 0;
      if (confPct < minConf) return false;

      if (!q) return true;
      const species = obs.primary_species_name || obs.detections?.[0]?.predicted_label || "";
      const habitat = obs.habitat_name || obs.habitat_category || "";
      return (
        obs.observation_code.toLowerCase().includes(q) ||
        species.toLowerCase().includes(q) ||
        habitat.toLowerCase().includes(q)
      );
    });
  }, [rows, search, typeFilter, statusFilter, minConf]);

  if (loading) {
    return <LoadingState label="Loading observation archive..." />;
  }

  if (error) {
    return <ErrorState message={error} onRetry={loadData} />;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-4"
    >
      {/* Filters */}
      <section className="border border-line bg-surface p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-4">
          <label htmlFor="obs-search" className="block text-[11px] text-inkMuted mb-1">
            Search code, species, or habitat
          </label>
          <input
            id="obs-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="DEMO-UNK, Pitta, Western Ghats..."
            className="w-full border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
          />
        </div>
        <div className="md:col-span-2">
          <label htmlFor="obs-type" className="block text-[11px] text-inkMuted mb-1">
            Modality
          </label>
          <select
            id="obs-type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="w-full border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
          >
            <option value="all">All Types</option>
            <option value="audio">Audio</option>
            <option value="image">Image</option>
            <option value="fused">Fused</option>
          </select>
        </div>
        <div className="md:col-span-3">
          <label htmlFor="obs-status" className="block text-[11px] text-inkMuted mb-1">
            Classification
          </label>
          <select
            id="obs-status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
          >
            <option value="all">All Classifications</option>
            <option value="known_species">Known Species</option>
            <option value="unknown_candidate">Unknown Candidate</option>
            <option value="uncertain">Uncertain</option>
            <option value="environmental_noise">Environmental Noise</option>
          </select>
        </div>
        <div className="md:col-span-3">
          <label htmlFor="obs-conf" className="block text-[11px] text-inkMuted mb-1">
            Min Confidence: <span className="font-mono text-ink">{minConf}%</span>
          </label>
          <input
            id="obs-conf"
            type="range"
            min="0"
            max="100"
            step="5"
            value={minConf}
            onChange={(e) => setMinConf(Number(e.target.value))}
            className="w-full accent-accent"
          />
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className={`${selected ? "xl:col-span-8" : "xl:col-span-12"} border border-line bg-surface p-4`}>
          <div className="mb-3 flex items-center justify-between text-xs">
            <span className="font-semibold uppercase tracking-wider text-ink">
              Observations ({filtered.length} of {rows.length})
            </span>
            <span className="text-inkDim text-[11px]">Select a row to inspect full record details</span>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title="No matching observations"
              description="Adjust your search query or filter selections."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-lineStrong text-[11px] uppercase tracking-wider text-inkDim">
                    <th className="py-2 pr-3 font-medium">Code</th>
                    <th className="py-2 pr-3 font-medium">Type</th>
                    <th className="py-2 pr-3 font-medium">Label</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">Conf.</th>
                    <th className="py-2 pr-3 font-medium">Priority</th>
                    <th className="py-2 pr-3 font-medium">Location</th>
                    <th className="py-2 font-medium">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filtered.map((obs) => {
                    const label =
                      obs.primary_species_name ||
                      obs.detections?.[0]?.predicted_label ||
                      humanizeLabel(obs.status);
                    const isSelected = selected?.id === obs.id;
                    return (
                      <tr
                        key={obs.id}
                        onClick={() => setSelected(obs)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? "bg-accentMuted/40" : "hover:bg-surfaceHover"
                        }`}
                      >
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-ink">
                          {obs.observation_code}
                          {obs.is_demo_data && (
                            <span className="ml-1.5 text-[10px] text-inkDim">[DEMO]</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 uppercase text-[11px] text-inkMuted">
                          {obs.observation_type}
                        </td>
                        <td className="py-2.5 pr-3 text-ink">{label}</td>
                        <td className="py-2.5 pr-3">
                          <StatusBadge status={obs.status} />
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-inkMuted">
                          {formatConfidence(obs.overall_confidence)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <PriorityBadge category={obs.priority_category} score={obs.priority_score} />
                        </td>
                        <td className="py-2.5 pr-3 text-[11px] text-inkMuted">
                          {obs.habitat_name || formatCoordinates(obs.latitude, obs.longitude)}
                        </td>
                        <td className="py-2.5 font-mono text-[11px] text-inkDim">
                          {formatDateTime(obs.observed_at)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {selected && (
          <aside className="xl:col-span-4 border border-line bg-surface p-4 space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-line pb-3">
              <div>
                <div className="font-mono text-[11px] text-inkDim">{selected.observation_code}</div>
                <h2 className="text-sm font-semibold text-ink mt-0.5">
                  {selected.primary_species_name ||
                    selected.detections?.[0]?.predicted_label ||
                    humanizeLabel(selected.status)}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="border border-lineStrong px-2 py-1 text-[11px] text-inkMuted hover:text-ink"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="border border-line bg-surfaceAlt p-2.5">
                <div className="text-[10px] uppercase text-inkDim">Status</div>
                <div className="mt-1">
                  <StatusBadge status={selected.status} />
                </div>
              </div>
              <div className="border border-line bg-surfaceAlt p-2.5">
                <div className="text-[10px] uppercase text-inkDim">Priority</div>
                <div className="mt-1">
                  <PriorityBadge category={selected.priority_category} score={selected.priority_score} />
                </div>
              </div>
            </div>

            <dl className="space-y-1.5 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-inkDim">Coordinates</dt>
                <dd className="font-mono text-ink">
                  {formatCoordinates(selected.latitude, selected.longitude)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-inkDim">Habitat</dt>
                <dd className="text-ink">{selected.habitat_name || "Unassigned"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-inkDim">Sensor ID</dt>
                <dd className="font-mono text-ink">{selected.source_sensor_id || "None"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-inkDim">Confidence</dt>
                <dd className="font-mono text-ink">{formatConfidence(selected.overall_confidence)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-inkDim">Observed At</dt>
                <dd className="font-mono text-ink">{formatDateTime(selected.observed_at)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-inkDim">Simulated Model</dt>
                <dd className="font-mono text-ink">
                  {selected.is_simulated_prediction ? "Yes (demo)" : "No"}
                </dd>
              </div>
            </dl>

            {selected.priority_explanation && (
              <div className="border border-line bg-surfaceAlt p-3 space-y-1">
                <div className="text-[11px] font-medium text-ink">Priority Explanation</div>
                <p className="text-[11px] text-inkMuted leading-relaxed">
                  {selected.priority_explanation}
                </p>
              </div>
            )}

            {selected.media_files?.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-medium uppercase tracking-wider text-inkDim">
                  Attached Media
                </div>
                {selected.media_files.map((m) => {
                  const url = resolveMediaUrl(m.public_url);
                  if (!url) return null;
                  if (m.media_type === "image" || m.media_type === "spectrogram") {
                    return (
                      <div key={m.id} className="border border-line bg-canvas p-1.5">
                        <div className="text-[10px] font-mono text-inkDim mb-1">{m.media_type}</div>
                        <img src={url} alt={m.original_filename} className="w-full" />
                      </div>
                    );
                  }
                  return (
                    <div key={m.id} className="border border-line bg-surfaceAlt p-2">
                      <div className="text-[10px] font-mono text-inkDim mb-1">{m.original_filename}</div>
                      <audio controls src={url} className="w-full h-8" />
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        )}
      </div>
    </motion.div>
  );
}
