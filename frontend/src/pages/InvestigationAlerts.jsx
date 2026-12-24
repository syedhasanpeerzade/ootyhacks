import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { fetchAlerts, peekAlertsCache } from "../services/dashboardService";
import { extractApiError } from "../services/api";
import { formatDateTime, humanizeLabel } from "../utils/formatters";
import { RefreshIcon } from "../components/common/Icons";
import { PriorityBadge, ProvenanceBadge } from "../components/common/StatusBadge";
import { EmptyState, ErrorState, InfoTip, LoadingState, PageHelp } from "../components/common/StateViews";
import { SmoothScrollSection } from "../components/common/SmoothScrollSection";

export default function InvestigationAlerts() {
  const [searchParams] = useSearchParams();
  const initialAck = searchParams.get("acknowledged") === "true";
  const [initialCache] = useState(() => peekAlertsCache(initialAck, 100));
  const [alerts, setAlerts] = useState(() => (Array.isArray(initialCache) ? initialCache : []));
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState(null);
  const [severityFilter, setSeverityFilter] = useState("all");
  const [includeAck, setIncludeAck] = useState(initialAck);

  useEffect(() => {
    const param = searchParams.get("acknowledged");
    if (param === "true") setIncludeAck(true);
    else if (param === "false") setIncludeAck(false);
  }, [searchParams]);

  const loadData = useCallback(async (forceRefresh = false) => {
    if (!peekAlertsCache(includeAck, 100) || forceRefresh) {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await fetchAlerts(includeAck, 100, forceRefresh ? { forceRefresh: true } : undefined);
      setAlerts(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [includeAck]);

  useEffect(() => {
    if (!peekAlertsCache(includeAck, 100)) {
      loadData();
    } else {
      const cached = peekAlertsCache(includeAck, 100);
      setAlerts(Array.isArray(cached) ? cached : []);
      setLoading(false);
    }
  }, [includeAck, loadData]);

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
    <div className="space-y-4">
      <div className="snap-section space-y-3">
        <div>
          <div className="flex items-center gap-1.5">
            <h1 className="text-2xl font-bold tracking-tight text-ink">Investigation Alerts</h1>
            <InfoTip
              label="About Investigation Alerts"
              text="Generated automatically when an observation is flagged as an unidentified candidate, cross-modal conflict, or recurring cluster."
            />
          </div>
          <p className="mt-1 text-xs text-inkMuted">
            Prioritized notifications requiring researcher review. Click any linked observation or cluster to inspect supporting evidence.
          </p>
        </div>
        <PageHelp featureKey="alerts" />
      </div>

      <SmoothScrollSection snap={false} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3.5 shadow-card">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="sev-filter" className="text-inkMuted">Severity:</label>
            <select
              id="sev-filter"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              className="rounded-lg border border-lineStrong bg-canvas px-2.5 py-1 text-xs text-ink focus:border-accent focus:outline-none"
            >
              <option value="all">All ({alerts.length})</option>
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
          className="inline-flex items-center gap-1.5 rounded-lg border border-lineStrong bg-surfaceAlt px-3 py-1.5 text-xs text-ink hover:bg-surfaceHover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <RefreshIcon className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </SmoothScrollSection>

      <SmoothScrollSection snap>
      {filtered.length === 0 ? (
        <EmptyState
          title="No alerts match current filters"
          description="High-priority unidentified observations and recurring clusters automatically generate alerts here."
          action={
            severityFilter !== "all" && (
              <button
                type="button"
                onClick={() => setSeverityFilter("all")}
                className="rounded-lg border border-accent/50 bg-accentMuted px-3.5 py-1.5 text-xs font-medium text-accent"
              >
                Show All Severities
              </button>
            )
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((alert) => (
            <article
              key={alert.id}
              className="rounded-xl border border-line bg-surface p-4 space-y-2 transition-colors hover:border-lineStrong shadow-card"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <PriorityBadge category={alert.severity} />
                  <span className="rounded-md border border-line bg-surfaceAlt px-2 py-0.5 text-[10px] font-mono uppercase text-inkMuted">
                    {humanizeLabel(alert.alert_type)}
                  </span>
                  <ProvenanceBadge isDemoData={alert.is_demo_data} isSimulated={alert.is_demo_data} />
                </div>
                <span className="font-mono text-[11px] text-inkDim">
                  {formatDateTime(alert.created_at)}
                </span>
              </div>

              <h3 className="text-sm font-semibold text-ink">{alert.title}</h3>
              <p className="text-xs text-inkMuted leading-relaxed">{alert.message}</p>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[11px] font-mono text-inkDim">
                <div className="flex flex-wrap items-center gap-4">
                  <span>Alert #{alert.id}</span>
                  {alert.observation_id && <span>Observation #{alert.observation_id}</span>}
                  {alert.cluster_id && <span>Cluster #{alert.cluster_id}</span>}
                  <span>Status: {alert.is_acknowledged ? "Acknowledged" : "Open"}</span>
                </div>
                <div className="flex items-center gap-3 font-sans">
                  {alert.observation_id && (
                    <Link
                      to={`/evidence-inspector?id=${alert.observation_id}`}
                      className="inline-flex items-center gap-1 text-accent hover:underline font-medium"
                    >
                      <span>Inspect Observation</span>
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  )}
                  {alert.cluster_id && (
                    <Link
                      to="/cluster-explorer"
                      className="inline-flex items-center gap-1 text-accent hover:underline font-medium"
                    >
                      <span>View Cluster</span>
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      </SmoothScrollSection>
    </div>
  );
}
