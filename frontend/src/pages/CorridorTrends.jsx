import { useCallback, useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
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
import { fetchDashboardSummary, fetchHabitats, fetchRecentObservations } from "../services/dashboardService";
import { extractApiError } from "../services/api";
import { humanizeLabel } from "../utils/formatters";
import { ErrorState, LoadingState } from "../components/common/StateViews";

const TOOLTIP_STYLE = {
  backgroundColor: "#121915",
  border: "1px solid #2B3D33",
  borderRadius: "8px",
  fontSize: "12px",
  color: "#F1F5F3"
};

export default function CorridorTrends() {
  const shouldReduceMotion = useReducedMotion();
  const [summary, setSummary] = useState(null);
  const [habitats, setHabitats] = useState([]);
  const [observations, setObservations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumRes, habRes, obsRes] = await Promise.all([
        fetchDashboardSummary(),
        fetchHabitats(),
        fetchRecentObservations(100)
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
    loadData();
  }, [loadData]);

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
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-5"
    >
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Corridor &amp; Trends</h1>
        <p className="mt-1 text-xs text-inkMuted">
          Habitat corridors, significance scores, and cumulative observation trends from the database.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <motion.section
          initial={{ opacity: 0, y: 14, scale: 0.985 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true, amount: 0.12 }}
          transition={{ type: "spring", stiffness: 230, damping: 26, mass: 0.7 }}
          className="rounded-xl border border-line bg-surface p-4 shadow-card transition-colors hover:border-lineStrong"
        >
          <h2 className="text-sm font-semibold text-ink mb-3">Cumulative Observation Trend</h2>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={cumulativeTrend}>
                <CartesianGrid stroke="#1E2B24" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: "#8F9E95", fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fill: "#8F9E95", fontSize: 11 }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Area type="monotone" dataKey="count" stroke="#52D160" fill="#52D160" fillOpacity={0.18} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </motion.section>

        <motion.section
          initial={{ opacity: 0, y: 14, scale: 0.985 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true, amount: 0.12 }}
          transition={{ type: "spring", stiffness: 230, damping: 26, mass: 0.7, delay: 0.05 }}
          className="rounded-xl border border-line bg-surface p-4 shadow-card transition-colors hover:border-lineStrong"
        >
          <h2 className="text-sm font-semibold text-ink mb-3">Observations by Habitat Category</h2>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={habitatChart}>
                <CartesianGrid stroke="#1E2B24" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: "#8F9E95", fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fill: "#8F9E95", fontSize: 11 }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" fill="#2A9D8F" radius={[6, 6, 0, 0]} barSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </motion.section>
      </div>

      <motion.section
        initial={{ opacity: 0, y: 16, scale: 0.988 }}
        whileInView={{ opacity: 1, y: 0, scale: 1 }}
        viewport={{ once: true, amount: 0.12 }}
        transition={{ type: "spring", stiffness: 225, damping: 26, mass: 0.72 }}
        className="rounded-xl border border-line bg-surface p-5 shadow-card space-y-3"
      >
        <h2 className="text-sm font-semibold text-ink">Monitoring Corridors &amp; Research Zones ({habitats.length})</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {habitats.map((hab, idx) => (
            <motion.article
              key={hab.id}
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={{ once: true, amount: 0.15 }}
              transition={{ type: "spring", stiffness: 240, damping: 25, mass: 0.68, delay: Math.min(idx * 0.045, 0.22) }}
              whileHover={shouldReduceMotion ? undefined : { y: -2.5, scale: 1.01 }}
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
                  Significance: {hab.significance_score !== null ? `${Math.round(hab.significance_score * 100)}%` : "Unavailable"}
                </span>
                <span>Source: {hab.data_source}</span>
              </div>
            </motion.article>
          ))}
        </div>
      </motion.section>
    </motion.div>
  );
}
