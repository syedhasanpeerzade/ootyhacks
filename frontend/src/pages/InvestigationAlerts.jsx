import { useCallback, useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { fetchAlerts } from "../services/dashboardService";
import { extractApiError } from "../services/api";
import { formatDateTime, humanizeLabel } from "../utils/formatters";
import { RefreshIcon } from "../components/common/Icons";
import { PriorityBadge } from "../components/common/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "../components/common/StateViews";

export default function InvestigationAlerts() {
  const shouldReduceMotion = useReducedMotion();
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [severityFilter, setSeverityFilter] = useState("all");
  const [includeAck, setIncludeAck] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAlerts(includeAck, 100);
      setAlerts(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [includeAck]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    if (severityFilter === "all") return alerts;
    return alerts.filter((a) => a.severity === severityFilter);
  }, [alerts, severityFilter]);

  if (loading) {
    return <LoadingState label="Loading investigation alerts..." />;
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
      <section className="flex flex-wrap items-center justify-between gap-3 border border-line bg-surface p-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="sev-filter" className="text-inkMuted">Severity:</label>
            <select
              id="sev-filter"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              className="border border-lineStrong bg-canvas px-2.5 py-1 text-xs text-ink focus:border-accent focus:outline-none"
            >
              <option value="all">All</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-inkMuted cursor-pointer">
            <input
              type="checkbox"
              checked={includeAck}
              onChange={(e) => setIncludeAck(e.target.checked)}
              className="accent-accent"
            />
            <span>Include acknowledged</span>
          </label>
        </div>

        <button
          type="button"
          onClick={loadData}
          className="inline-flex items-center gap-1.5 border border-lineStrong bg-surfaceAlt px-3 py-1.5 text-xs text-ink hover:bg-surfaceHover"
        >
          <RefreshIcon className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </section>

      {filtered.length === 0 ? (
        <EmptyState
          title="No alerts match current filters"
          description="High-priority unidentified observations and recurring clusters generate alerts here."
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((alert, idx) => (
            <motion.article
              key={alert.id}
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={{ once: true, amount: 0.12 }}
              transition={{ type: "spring", stiffness: 240, damping: 25, mass: 0.68, delay: Math.min(idx * 0.04, 0.2) }}
              whileHover={shouldReduceMotion ? undefined : { y: -2, scale: 1.005 }}
              className="border border-line bg-surface p-4 space-y-2 transition-colors hover:border-lineStrong"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <PriorityBadge category={alert.severity} />
                  <span className="border border-line bg-surfaceAlt px-2 py-0.5 text-[10px] font-mono uppercase text-inkMuted">
                    {humanizeLabel(alert.alert_type)}
                  </span>
                  {alert.is_demo_data && (
                    <span className="text-[10px] font-mono text-inkDim">[DEMO]</span>
                  )}
                </div>
                <span className="font-mono text-[11px] text-inkDim">
                  {formatDateTime(alert.created_at)}
                </span>
              </div>

              <h3 className="text-sm font-semibold text-ink">{alert.title}</h3>
              <p className="text-xs text-inkMuted leading-relaxed">{alert.message}</p>

              <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] font-mono text-inkDim">
                <span>Alert ID: {alert.id}</span>
                {alert.observation_id && <span>Observation ID: {alert.observation_id}</span>}
                {alert.cluster_id && <span>Cluster ID: {alert.cluster_id}</span>}
                <span>Status: {alert.is_acknowledged ? "Acknowledged" : "Open"}</span>
              </div>
            </motion.article>
          ))}
        </div>
      )}
    </motion.div>
  );
}
