import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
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
  peekDiscoveryCache,
  runDiscoveryClustering
} from "../services/discoveryService";
import { extractApiError } from "../services/api";
import { formatConfidence, formatDateTime, humanizeLabel } from "../utils/formatters";
import { RefreshIcon } from "../components/common/Icons";
import { PriorityBadge, ProvenanceBadge } from "../components/common/StatusBadge";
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

const TOOLTIP_STYLE = {
  backgroundColor: "#121915",
  border: "1px solid #2B3D33",
  borderRadius: "8px",
  fontSize: "12px",
  color: "#F1F5F3"
};

export default function DiscoveryEngine({ mode } = {}) {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const isClusterMode = mode ? mode === "cluster" : location.pathname === "/cluster-explorer";
  const sortMode = searchParams.get("sort");

  const [initialCache] = useState(() => peekDiscoveryCache());
  const [candidates, setCandidates] = useState(() =>
    Array.isArray(initialCache?.candidates) ? initialCache.candidates : []
  );
  const [clusters, setClusters] = useState(() =>
    Array.isArray(initialCache?.clusters) ? initialCache.clusters : []
  );
  const [loading, setLoading] = useState(() => !initialCache);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(null);
  const [runMessage, setRunMessage] = useState(null);

  const [eps, setEps] = useState("0.45");
  const [minSamples, setMinSamples] = useState("2");
  const [modality, setModality] = useState("all");

  const loadData = useCallback(async (forceRefresh = false) => {
    if (!peekDiscoveryCache() || forceRefresh) {
      setLoading(true);
    }
    setError(null);
    try {
      const opts = forceRefresh ? { forceRefresh: true } : undefined;
      const [unkRes, cluRes] = await Promise.all([
        fetchUnknownCandidates(opts),
        fetchDiscoveryClusters(opts)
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
    if (!initialCache) {
      loadData();
    }
  }, [initialCache, loadData]);

  const handleRunClustering = async (event) => {
    if (event) event.preventDefault();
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
        `Evaluated ${res.candidates_evaluated} candidate(s) and grouped ${res.clusters_created_or_updated} similar cluster(s) (${res.noise_points} standalone).`
      );
      await loadData();
    } catch (err) {
      setError(extractApiError(err, "Clustering request failed."));
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    if (loading) return;
    if (location.hash === "#chart") {
      const el = document.getElementById("cluster-chart-section");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [loading, location.hash]);

  const sortedCandidates = useMemo(() => {
    if (sortMode !== "priority") return candidates;
    return [...candidates].sort((a, b) => Number(b.priority_score || 0) - Number(a.priority_score || 0));
  }, [candidates, sortMode]);

  const clusterChartData = clusters.map((c) => ({
    code: c.cluster_code,
    similarity: Number((c.similarity_score * 100).toFixed(1)),
    recurrence: Number((c.recurrence_score * 100).toFixed(1))
  }));

  if (loading) {
    return <LoadingState label="Loading candidates and similarity groups..." />;
  }

  const candidateTable = (
    <section className="snap-section rounded-xl border border-line bg-surface p-4 space-y-3 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <h2 className="text-sm font-semibold text-ink">
            Unidentified Candidates ({candidates.length})
          </h2>
          <InfoTip
            label="About unidentified candidates"
            text="Low-confidence wildlife detections awaiting expert review. Environmental noise is excluded."
          />
        </div>
        <Link to="/validation-lab" className="text-xs font-medium text-accent hover:underline">
          Upload New Sample
        </Link>
      </div>

      {candidates.length === 0 ? (
        <EmptyState
          title="No unidentified candidates in queue"
          description="Low-confidence wildlife audio or camera-trap detections appear here automatically."
          action={
            <Link
              to="/validation-lab"
              className="rounded-lg border border-accent/50 bg-accentMuted px-3.5 py-1.5 text-xs font-medium text-accent"
            >
              Open Validation Lab
            </Link>
          }
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-lineStrong text-[11px] uppercase tracking-wider text-inkDim">
                <th className="py-2.5 pr-3 font-medium">Candidate</th>
                <th className="py-2.5 pr-3 font-medium">Type</th>
                <th className="py-2.5 pr-3 font-medium">Confidence</th>
                <th className="py-2.5 pr-3 font-medium">Priority</th>
                <th className="py-2.5 pr-3 font-medium">Site &amp; Date</th>
                <th className="py-2.5 font-medium text-right">Review</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {sortedCandidates.map((item) => (
                <tr key={item.detection_id} className="hover:bg-surfaceHover transition-colors">
                  <td className="py-3 pr-3">
                    <div className="font-medium text-[#E5C57B]">{item.predicted_label}</div>
                    <div className="mt-0.5 flex items-center gap-2 text-[10.5px] font-mono text-inkDim">
                      <span>{item.observation_code}</span>
                      <ProvenanceBadge isDemoData={item.is_demo_data} isSimulated={item.is_simulated} />
                    </div>
                  </td>
                  <td className="py-3 pr-3 uppercase text-[11px] text-inkMuted">
                    {item.modality}
                    {item.cluster_code && (
                      <div className="mt-0.5 font-mono text-[10px] text-accent">{item.cluster_code}</div>
                    )}
                  </td>
                  <td className="py-3 pr-3 font-mono text-inkMuted">
                    {formatConfidence(item.confidence)}
                  </td>
                  <td className="py-3 pr-3">
                    <PriorityBadge category={item.priority_category} score={item.priority_score} />
                  </td>
                  <td className="py-3 pr-3 text-[11px] text-inkMuted">
                    <div>{item.habitat_category ? humanizeLabel(item.habitat_category) : "Unassigned"}</div>
                    <div className="font-mono text-[10.5px] text-inkDim">{formatDateTime(item.observed_at)}</div>
                  </td>
                  <td className="py-3 text-right">
                    <Link
                      to={`/evidence-inspector?id=${item.observation_id}`}
                      className="inline-flex items-center gap-1 rounded-md border border-lineStrong bg-surfaceAlt px-2.5 py-1 text-[11px] font-medium text-ink hover:border-accent/50 hover:text-accent"
                    >
                      <span>Inspect</span>
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );

  const clusteringPanel = (
    <form onSubmit={handleRunClustering} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-inkMuted">
          Automatically group unidentified detections that share similar acoustic or visual features.
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1 rounded-lg border border-lineStrong bg-surface px-3 py-1.5 text-xs text-inkMuted hover:text-ink"
          >
            <RefreshIcon className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="submit"
            disabled={running}
            className="rounded-lg border border-accent bg-accent px-4 py-1.5 text-xs font-semibold text-canvas hover:bg-accentHover disabled:opacity-50"
          >
            {running ? "Grouping..." : "Find Similar Groups"}
          </button>
        </div>
      </div>

      <Disclosure
        label="Advanced clustering settings (DBSCAN)"
        summary={`eps=${eps} · min_samples=${minSamples} · ${modality}`}
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="eps-input" className="flex items-center gap-1 text-[11px] text-inkMuted mb-1">
              <span>Similarity Radius (eps)</span>
              <InfoTip
                label="About Epsilon"
                text="Maximum feature distance for two detections to group together. Smaller values create stricter groups."
              />
            </label>
            <input
              id="eps-input"
              type="number"
              step="0.05"
              min="0.05"
              max="2"
              value={eps}
              onChange={(e) => setEps(e.target.value)}
              className="w-full rounded-lg border border-lineStrong bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="min-samples" className="flex items-center gap-1 text-[11px] text-inkMuted mb-1">
              <span>Minimum Group Size</span>
              <InfoTip
                label="About Min Samples"
                text="Minimum number of matching detections required to form a group (at least 2)."
              />
            </label>
            <input
              id="min-samples"
              type="number"
              min="2"
              max="20"
              value={minSamples}
              onChange={(e) => setMinSamples(e.target.value)}
              className="w-full rounded-lg border border-lineStrong bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="cluster-modality" className="block text-[11px] text-inkMuted mb-1">
              Modality Filter
            </label>
            <select
              id="cluster-modality"
              value={modality}
              onChange={(e) => setModality(e.target.value)}
              className="w-full rounded-lg border border-lineStrong bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
            >
              <option value="all">All Modalities</option>
              <option value="audio">Audio Only</option>
              <option value="image">Image Only</option>
            </select>
          </div>
        </div>
      </Disclosure>
    </form>
  );

  const clusterCards = (
    <SmoothScrollSection snap className="space-y-3">
      <div className="flex items-center gap-1.5">
        <h2 className="text-sm font-semibold text-ink">Similarity Groups ({clusters.length})</h2>
        <InfoTip
          label="About Similarity Groups"
          text="Groups of recurring unfamiliar observations awaiting expert confirmation—not confirmed new species."
        />
      </div>

      {clusters.length === 0 ? (
        <EmptyState
          title="No similarity groups created yet"
          description="Click 'Find Similar Groups' when at least two similar unidentified detections are in the queue."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {clusters.map((cluster) => (
            <article
              key={cluster.id}
              className="rounded-xl border border-line bg-surface p-4 space-y-2.5 transition-colors hover:border-lineStrong shadow-card"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono text-[11px] text-inkDim">{cluster.cluster_code}</div>
                  <h3 className="text-sm font-semibold text-ink mt-0.5">{cluster.label}</h3>
                </div>
                <span className="rounded-md border border-warn/50 bg-warn/10 px-2 py-0.5 text-[10px] uppercase text-[#E5C57B]">
                  {humanizeLabel(cluster.status)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs border-y border-line py-2">
                <div>
                  <div className="text-[10px] uppercase text-inkDim">Detections</div>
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
              <div className="flex items-center justify-between text-[11px] font-mono text-inkDim">
                <span>Modality: {cluster.modality}</span>
                <ProvenanceBadge isDemoData={cluster.is_demo_data} isSimulated={cluster.is_demo_data} />
              </div>
            </article>
          ))}
        </div>
      )}
    </SmoothScrollSection>
  );

  return (
    <div className="space-y-5">
      <div className="snap-section space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ink">
              {isClusterMode ? "Cluster Explorer" : "Discovery Queue"}
            </h1>
            <p className="mt-1 text-xs text-inkMuted">
              {isClusterMode
                ? "Discover recurring patterns among unidentified wildlife observations using similarity grouping."
                : "Review low-confidence wildlife detections flagged for expert verification (noise excluded)."}
            </p>
          </div>

          <Link
            to={isClusterMode ? "/discovery-queue" : "/cluster-explorer"}
            className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
          >
            <span>{isClusterMode ? "View Candidate Queue" : "Open Sound & Photo Clusters"}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <PageHelp featureKey={isClusterMode ? "clusterExplorer" : "discoveryQueue"} />
      </div>

      {error && <ErrorState message={error} onRetry={loadData} />}
      {runMessage && (
        <NoticeBanner tone="info" title="Clustering Updated" onDismiss={() => setRunMessage(null)}>
          {runMessage}
        </NoticeBanner>
      )}

      {isClusterMode ? (
        <>
          <SmoothScrollSection snap className="rounded-xl border border-line bg-surface p-4 shadow-card">
            {clusteringPanel}
          </SmoothScrollSection>
          {clusterCards}
          <div id="cluster-chart-section" className="snap-section scroll-mt-20">
            <Disclosure
              label="View similarity chart & individual candidates"
              summary={`${clusters.length} cluster(s) · ${candidates.length} candidate(s)`}
              defaultOpen={location.hash === "#chart"}
            >
            <div className="space-y-4">
              {clusterChartData.length > 0 && (
                <div className="h-[200px] rounded-lg border border-line bg-surface p-3">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={clusterChartData} margin={{ top: 4, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid stroke="#1E2B24" strokeDasharray="2 2" vertical={false} />
                      <XAxis dataKey="code" tick={{ fill: "#8F9E95", fontSize: 11 }} />
                      <YAxis domain={[0, 100]} tick={{ fill: "#8F9E95", fontSize: 11 }} />
                      <Tooltip contentStyle={TOOLTIP_STYLE} />
                      <Bar dataKey="similarity" name="Similarity %" fill="#52D160" barSize={20} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                      <Bar dataKey="recurrence" name="Recurrence %" fill="#2A9D8F" barSize={20} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
              {candidateTable}
            </div>
            </Disclosure>
          </div>
        </>
      ) : (
        <>
          {candidateTable}
          <SmoothScrollSection snap>
            <Disclosure
              label="Group similar candidates into clusters"
              summary={`${clusters.length} existing similarity group(s)`}
            >
              <div className="space-y-4">
                {clusteringPanel}
                {clusterCards}
              </div>
            </Disclosure>
          </SmoothScrollSection>
        </>
      )}
    </div>
  );
}
