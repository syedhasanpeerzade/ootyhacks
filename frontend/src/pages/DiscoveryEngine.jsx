import { useCallback, useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import {
  fetchDiscoveryClusters,
  fetchUnknownCandidates,
  runDiscoveryClustering
} from "../services/discoveryService";
import { extractApiError } from "../services/api";
import { formatConfidence, formatCoordinates, formatDateTime, humanizeLabel } from "../utils/formatters";
import { RefreshIcon } from "../components/common/Icons";
import { PriorityBadge } from "../components/common/StatusBadge";
import { EmptyState, ErrorState, LoadingState, NoticeBanner } from "../components/common/StateViews";

const TOOLTIP_STYLE = {
  backgroundColor: "#141F1A",
  border: "1px solid #2E453A",
  borderRadius: "2px",
  fontSize: "12px",
  color: "#E7EEEA"
};

export default function DiscoveryEngine() {
  const shouldReduceMotion = useReducedMotion();
  const [candidates, setCandidates] = useState([]);
  const [clusters, setClusters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(null);
  const [runMessage, setRunMessage] = useState(null);

  const [eps, setEps] = useState("0.45");
  const [minSamples, setMinSamples] = useState("2");
  const [modality, setModality] = useState("all");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [unkRes, cluRes] = await Promise.all([
        fetchUnknownCandidates(),
        fetchDiscoveryClusters()
      ]);
      setCandidates(Array.isArray(unkRes) ? unkRes : []);
      setClusters(Array.isArray(cluRes) ? cluRes : []);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRunClustering = async (event) => {
    event.preventDefault();
    setRunning(true);
    setError(null);
    setRunMessage(null);
    try {
      const res = await runDiscoveryClustering({
        eps: parseFloat(eps) || 0.45,
        min_samples: parseInt(minSamples, 10) || 2,
        modality: modality === "all" ? null : modality
      });
      setRunMessage(
        `${res.algorithm}: evaluated ${res.candidates_evaluated} candidate(s), created ${res.clusters_created_or_updated} cluster(s), ${res.noise_points} unclustered outlier(s).`
      );
      await loadData();
    } catch (err) {
      setError(extractApiError(err, "Clustering request failed."));
    } finally {
      setRunning(false);
    }
  };

  const clusterChartData = clusters.map((c) => ({
    code: c.cluster_code,
    similarity: Number((c.similarity_score * 100).toFixed(1)),
    recurrence: Number((c.recurrence_score * 100).toFixed(1))
  }));

  if (loading) {
    return <LoadingState label="Loading unidentified candidates and clusters..." />;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-5"
    >
      <NoticeBanner tone="warn" title="Verification Notice">
        Items listed below are unidentified biological candidates awaiting expert review. They are
        not confirmed newly discovered species. Environmental noise detections are strictly excluded.
      </NoticeBanner>

      {error && <ErrorState message={error} onRetry={loadData} />}
      {runMessage && <NoticeBanner tone="info" title="Clustering Complete">{runMessage}</NoticeBanner>}

      {/* Controls & cluster chart */}
      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.985 }}
        whileInView={{ opacity: 1, y: 0, scale: 1 }}
        viewport={{ once: true, amount: 0.12 }}
        transition={{ type: "spring", stiffness: 230, damping: 26, mass: 0.7 }}
        className="grid grid-cols-1 lg:grid-cols-12 gap-4"
      >
        <form
          onSubmit={handleRunClustering}
          className="lg:col-span-4 border border-line bg-surface p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-ink">
              DBSCAN Clustering Control
            </h2>
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-1 border border-line bg-surfaceAlt px-2 py-1 text-[11px] text-inkMuted hover:text-ink"
            >
              <RefreshIcon className="w-3 h-3" />
              <span>Reload</span>
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="eps-input" className="block text-[11px] text-inkMuted mb-1">
                Epsilon (eps)
              </label>
              <input
                id="eps-input"
                type="number"
                step="0.05"
                min="0.05"
                max="2"
                value={eps}
                onChange={(e) => setEps(e.target.value)}
                className="w-full border border-lineStrong bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="min-samples" className="block text-[11px] text-inkMuted mb-1">
                Min Samples
              </label>
              <input
                id="min-samples"
                type="number"
                min="2"
                max="20"
                value={minSamples}
                onChange={(e) => setMinSamples(e.target.value)}
                className="w-full border border-lineStrong bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label htmlFor="cluster-modality" className="block text-[11px] text-inkMuted mb-1">
              Modality Filter
            </label>
            <select
              id="cluster-modality"
              value={modality}
              onChange={(e) => setModality(e.target.value)}
              className="w-full border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
            >
              <option value="all">All Modalities</option>
              <option value="audio">Audio Only</option>
              <option value="image">Image Only</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={running}
            className="w-full border border-accent bg-accent px-3 py-2 text-xs font-semibold text-canvas hover:bg-accentHover disabled:opacity-50 transition-transform active:scale-[0.99]"
          >
            {running ? "Running Clustering..." : "Run Clustering"}
          </button>
        </form>

        <div className="lg:col-span-8 border border-line bg-surface p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-ink">
              Cluster Similarity &amp; Recurrence (%)
            </h2>
            <span className="font-mono text-[11px] text-inkDim">{clusters.length} stored cluster(s)</span>
          </div>
          {clusterChartData.length ? (
            <div className="h-[210px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={clusterChartData} margin={{ top: 4, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid stroke="#22332B" strokeDasharray="2 2" vertical={false} />
                  <XAxis dataKey="code" tick={{ fill: "#95A89E", fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fill: "#95A89E", fontSize: 11 }} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Bar dataKey="similarity" name="Similarity %" fill="#2D8A68" barSize={20} />
                  <Bar dataKey="recurrence" name="Recurrence %" fill="#2A7C7B" barSize={20} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-[210px] flex items-center justify-center text-xs text-inkMuted border border-line bg-surfaceAlt">
              No discovery clusters available yet. Run DBSCAN clustering to group similar candidates.
            </div>
          )}
        </div>
      </motion.div>

      {/* Stored cluster details */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-ink">
          Discovery Clusters ({clusters.length})
        </h2>
        {clusters.length === 0 ? (
          <EmptyState
            title="No recurring clusters stored"
            description="At least two similar unidentified biological candidates are required to form a cluster."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {clusters.map((cluster, idx) => (
              <motion.article
                key={cluster.id}
                initial={{ opacity: 0, y: 14, scale: 0.98 }}
                whileInView={{ opacity: 1, y: 0, scale: 1 }}
                viewport={{ once: true, amount: 0.12 }}
                transition={{ type: "spring", stiffness: 230, damping: 25, mass: 0.7, delay: Math.min(idx * 0.05, 0.24) }}
                whileHover={shouldReduceMotion ? undefined : { y: -3, scale: 1.01 }}
                className="border border-line bg-surface p-4 space-y-2.5 transition-colors hover:border-lineStrong"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-[11px] text-inkDim">{cluster.cluster_code}</div>
                    <h3 className="text-sm font-semibold text-ink mt-0.5">{cluster.label}</h3>
                  </div>
                  <span className="border border-warn/50 bg-warn/10 px-2 py-0.5 text-[10px] uppercase text-[#E5C57B]">
                    {humanizeLabel(cluster.status)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs border-y border-line py-2">
                  <div>
                    <div className="text-[10px] uppercase text-inkDim">Observations</div>
                    <div className="font-mono text-ink mt-0.5">{cluster.observation_count}</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-inkDim">Similarity</div>
                    <div className="font-mono text-ink mt-0.5">{formatConfidence(cluster.similarity_score)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-inkDim">Recurrence</div>
                    <div className="font-mono text-ink mt-0.5">{formatConfidence(cluster.recurrence_score)}</div>
                  </div>
                </div>
                <p className="text-xs text-inkMuted leading-relaxed">{cluster.summary}</p>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-inkDim">
                  <span>Algorithm: {cluster.algorithm}</span>
                  <span>Modality: {cluster.modality}</span>
                  {cluster.is_demo_data && <span>[DEMO]</span>}
                </div>
              </motion.article>
            ))}
          </div>
        )}
      </section>

      {/* Unknown candidate table */}
      <motion.section
        initial={{ opacity: 0, y: 16, scale: 0.99 }}
        whileInView={{ opacity: 1, y: 0, scale: 1 }}
        viewport={{ once: true, amount: 0.1 }}
        transition={{ type: "spring", stiffness: 220, damping: 26, mass: 0.75 }}
        className="border border-line bg-surface p-4 space-y-3"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-ink">
            Unidentified Biological Candidates ({candidates.length})
          </h2>
        </div>
        {candidates.length === 0 ? (
          <EmptyState
            title="No unidentified biological candidates"
            description="Low-confidence biological detections will appear here automatically."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-lineStrong text-[11px] uppercase tracking-wider text-inkDim">
                  <th className="py-2 pr-3 font-medium">Observation</th>
                  <th className="py-2 pr-3 font-medium">Type</th>
                  <th className="py-2 pr-3 font-medium">Candidate Label</th>
                  <th className="py-2 pr-3 font-medium">Confidence</th>
                  <th className="py-2 pr-3 font-medium">Cluster</th>
                  <th className="py-2 pr-3 font-medium">Priority</th>
                  <th className="py-2 pr-3 font-medium">Habitat / Coords</th>
                  <th className="py-2 font-medium">Observed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {candidates.map((item) => (
                  <tr key={item.detection_id} className="hover:bg-surfaceHover">
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-ink">
                      {item.observation_code}
                      {item.is_demo_data && (
                        <span className="ml-1.5 text-[10px] text-inkDim">[DEMO]</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 uppercase text-[11px] text-inkMuted">{item.modality}</td>
                    <td className="py-2.5 pr-3 text-[#E5C57B]">{item.predicted_label}</td>
                    <td className="py-2.5 pr-3 font-mono text-inkMuted">
                      {formatConfidence(item.confidence)}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-inkMuted">
                      {item.cluster_code || "Unclustered"}
                    </td>
                    <td className="py-2.5 pr-3">
                      <PriorityBadge category={item.priority_category} score={item.priority_score} />
                    </td>
                    <td className="py-2.5 pr-3 text-[11px] text-inkMuted">
                      {item.habitat_category ? humanizeLabel(item.habitat_category) : "Unassigned"}{" "}
                      <span className="font-mono text-inkDim">
                        ({formatCoordinates(item.latitude, item.longitude)})
                      </span>
                    </td>
                    <td className="py-2.5 font-mono text-[11px] text-inkDim">
                      {formatDateTime(item.observed_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </motion.section>
    </motion.div>
  );
}
