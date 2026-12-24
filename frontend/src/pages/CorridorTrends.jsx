import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import {
  fetchDashboardSummary,
  fetchHabitats,
  fetchRecentObservations,
  peekCorridorCache
} from "../services/dashboardService";
import { extractApiError } from "../services/api";
import { humanizeLabel } from "../utils/formatters";
import { EmptyState, ErrorState, InfoTip, LoadingState, PageHelp } from "../components/common/StateViews";
import { SmoothScrollSection } from "../components/common/SmoothScrollSection";

const TOOLTIP_STYLE = {
  backgroundColor: "#121915",
  border: "1px solid #2B3D33",
  borderRadius: "8px",
  fontSize: "12px",
  color: "#F1F5F3"
};

export default function CorridorTrends() {
  const location = useLocation();
  const [initialCache] = useState(() => peekCorridorCache());
  const [summary, setSummary] = useState(() => initialCache?.summary ?? null);
  const [habitats, setHabitats] = useState(() =>
    Array.isArray(initialCache?.habitats) ? initialCache.habitats : []
  );
  const [observations, setObservations] = useState(() =>
    Array.isArray(initialCache?.observations) ? initialCache.observations : []
  );
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState(null);

  const loadData = useCallback(async (forceRefresh = false) => {
    if (!peekCorridorCache() || forceRefresh) {
      setLoading(true);
    }
    setError(null);
    try {
      const opts = forceRefresh ? { forceRefresh: true } : undefined;
      const [sumRes, habRes, obsRes] = await Promise.all([
        fetchDashboardSummary(opts),
        fetchHabitats(opts),
        fetchRecentObservations(100, opts)
      ]);
      setSummary(sumRes);
      setHabitats(Array.isArray(habRes) ? habRes : []);
      setObservations(Array.isArray(obsRes) ? obsRes : []);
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

  useEffect(() => {
    if (loading || !location.hash) return;
    const el = document.getElementById(location.hash.slice(1));
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [loading, location.hash]);

  const habitatChart = useMemo(() => {
    if (!summary?.habitat_breakdown) return [];
    return Object.entries(summary.habitat_breakdown).map(([name, count]) => ({
      name: humanizeLabel(name),
      count
    }));
  }, [summary]);

  const cumulativeTrend = useMemo(() => {
    const sorted = [...observations].sort(
      (a, b) => new Date(a.observed_at).getTime() - new Date(b.observed_at).getTime()
    );
    const map = new Map();
    let total = 0;
    for (const o of sorted) {
      const d = new Date(o.observed_at);
      const key = `${d.toLocaleString(undefined, { month: "short" })} ${d.getDate()}`;
      total += 1;
      map.set(key, total);
    }
    return Array.from(map.entries()).map(([date, count]) => ({ date, count }));
  }, [observations]);

  if (loading) return <LoadingState label="Loading corridor and trend analytics..." />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-5">
      <div className="snap-section space-y-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Corridor &amp; Trends</h1>
          <p className="mt-1 text-xs text-inkMuted">
            Track observation activity over time and compare wildlife activity across habitat types.
          </p>
        </div>
        <PageHelp featureKey="corridorTrends" />
      </div>

      <div id="activity-trends" className="snap-section scroll-mt-20 grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-line bg-surface p-4 shadow-card transition-colors hover:border-lineStrong">
          <div className="flex items-center gap-1.5 mb-3">
            <h2 className="text-sm font-semibold text-ink">Cumulative Observation Trend</h2>
            <InfoTip
              label="About Cumulative Trend"
              text="Shows the running total of stored audio, image, and fused observations ordered by field timestamp."
            />
          </div>
          <div className="h-[260px]">
            {cumulativeTrend.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={cumulativeTrend}>
                  <CartesianGrid stroke="#1E2B24" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="date" tick={{ fill: "#8F9E95", fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: "#8F9E95", fontSize: 11 }} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Area type="monotone" dataKey="count" name="Cumulative" stroke="#52D160" fill="#52D160" fillOpacity={0.18} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-inkDim">
                No timestamped observations recorded yet.
              </div>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-line bg-surface p-4 shadow-card transition-colors hover:border-lineStrong">
          <div className="flex items-center gap-1.5 mb-3">
            <h2 className="text-sm font-semibold text-ink">Observations by Habitat Category</h2>
            <InfoTip
              label="About Habitat Breakdown"
              text="Counts observations linked to forest, wetland, grassland, or other corridors. Unassigned records appear if coordinates did not match a site."
            />
          </div>
          <div className="h-[260px]">
            {habitatChart.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={habitatChart}>
                  <CartesianGrid stroke="#1E2B24" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: "#8F9E95", fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: "#8F9E95", fontSize: 11 }} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Bar dataKey="count" name="Observations" fill="#2A9D8F" radius={[6, 6, 0, 0]} barSize={36} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-inkDim">
                No habitat breakdown data available yet.
              </div>
            )}
          </div>
        </section>
      </div>

      <SmoothScrollSection snap id="research-zones" className="scroll-mt-20 rounded-xl border border-line bg-surface p-5 shadow-card space-y-3">
        <div className="flex items-center gap-1.5">
          <h2 className="text-sm font-semibold text-ink">
            Monitoring Corridors &amp; Research Zones ({habitats.length})
          </h2>
          <InfoTip
            label="About Significance Score"
            text="Stored ecological importance (0-100%). Shows 'Unavailable' when no external dataset score was supplied—missing data is never invented."
          />
        </div>
        {habitats.length === 0 ? (
          <EmptyState
            title="No research zones registered"
            description="Create a monitoring habitat in Field Research to begin mapping corridor coverage."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {habitats.map((hab) => (
              <article
                key={hab.id}
                className="rounded-lg border border-line bg-surfaceAlt p-4 space-y-1.5 transition-colors hover:border-lineStrong"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold text-ink">{hab.name}</h3>
                  <span className="rounded-full border border-accent/40 bg-accentMuted px-2.5 py-0.5 text-[10px] font-medium uppercase text-accent">
                    {hab.category}
                  </span>
                </div>
                {hab.description && <p className="text-xs text-inkMuted">{hab.description}</p>}
                <div className="pt-1 flex flex-wrap gap-4 text-[11px] font-mono text-inkDim">
                  <span>
                    Habitat Importance:{" "}
                    {hab.significance_score !== null ? `${Math.round(hab.significance_score * 100)}%` : "Not yet rated"}
                  </span>
                  <span>Source: {hab.data_source}</span>
                </div>
              </article>
            ))}
          </div>
        )}
      </SmoothScrollSection>
    </div>
  );
}
