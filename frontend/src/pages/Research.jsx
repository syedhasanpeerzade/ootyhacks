import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Search, X } from "lucide-react";
import { fetchObservations, peekResearchCache } from "../services/observationService";
import { fetchSpecies } from "../services/dashboardService";
import { extractApiError } from "../services/api";
import { formatConfidence, formatCoordinates, formatDateTime, humanizeLabel } from "../utils/formatters";
import { PriorityBadge, ProvenanceBadge, StatusBadge } from "../components/common/StatusBadge";
import { EmptyState, ErrorState, InfoTip, LoadingState, PageHelp } from "../components/common/StateViews";
import { SmoothScrollSection } from "../components/common/SmoothScrollSection";

const PAGE_SIZE = 30;

const ObservationRow = memo(function ObservationRow({ obs }) {
  const lbl =
    obs.primary_species_name ||
    obs.detections?.[0]?.predicted_label ||
    humanizeLabel(obs.status);
  return (
    <tr className="hover:bg-surfaceHover transition-colors">
      <td className="py-3 px-4">
        <div className="font-medium text-ink">{lbl}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10.5px] font-mono text-inkDim">
          <span>{obs.observation_code}</span>
          <span className="uppercase">{obs.observation_type}</span>
          <ProvenanceBadge
            isDemoData={obs.is_demo_data}
            isSimulated={obs.is_simulated_prediction}
          />
        </div>
      </td>
      <td className="py-3 px-4">
        <StatusBadge status={obs.status} />
      </td>
      <td className="py-3 px-4 font-mono text-inkMuted">
        {formatConfidence(obs.overall_confidence)}
      </td>
      <td className="py-3 px-4">
        <PriorityBadge category={obs.priority_category} score={obs.priority_score} />
      </td>
      <td className="py-3 px-4 text-inkMuted">
        <div>{obs.habitat_name || formatCoordinates(obs.latitude, obs.longitude)}</div>
        <div className="font-mono text-[10.5px] text-inkDim">{formatDateTime(obs.observed_at)}</div>
      </td>
      <td className="py-3 px-4 text-right">
        <Link
          to={`/evidence-inspector?id=${obs.id}`}
          className="inline-flex items-center gap-1 rounded-md border border-lineStrong bg-surfaceAlt px-2.5 py-1 text-[11px] font-medium text-ink hover:border-accent/50 hover:text-accent"
        >
          <span>Inspect</span>
          <ArrowRight className="h-3 w-3" />
        </Link>
      </td>
    </tr>
  );
});

export default function Research() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get("q") || "";

  const initialTab = searchParams.get("tab") === "species" ? "species" : "observations";
  const initialType = searchParams.get("type") || "all";

  const [initialCache] = useState(() => peekResearchCache());
  const [tab, setTab] = useState(initialTab);
  const [query, setQuery] = useState(initialQuery);
  const [typeFilter, setTypeFilter] = useState(initialType);
  const [statusFilter, setStatusFilter] = useState("all");
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [observations, setObservations] = useState(() =>
    Array.isArray(initialCache?.observations) ? initialCache.observations : []
  );
  const [species, setSpecies] = useState(() =>
    Array.isArray(initialCache?.species) ? initialCache.species : []
  );
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState(null);

  useEffect(() => {
    setQuery(searchParams.get("q") || "");
    const paramTab = searchParams.get("tab");
    if (paramTab === "species" || paramTab === "observations") {
      setTab(paramTab);
    }
    const paramType = searchParams.get("type");
    setTypeFilter(paramType || "all");
  }, [searchParams]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [obsRes, spRes] = await Promise.all([
        fetchObservations({ limit: 200 }),
        fetchSpecies()
      ]);
      setObservations(Array.isArray(obsRes) ? obsRes : []);
      setSpecies(Array.isArray(spRes) ? spRes : []);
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

  const hasActiveFilters = query.trim() !== "" || typeFilter !== "all" || statusFilter !== "all";

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [query, typeFilter, statusFilter, tab]);

  const clearFilters = () => {
    setQuery("");
    setTypeFilter("all");
    setStatusFilter("all");
    setVisibleLimit(PAGE_SIZE);
    setSearchParams({});
  };

  const filteredObs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return observations.filter((obs) => {
      if (typeFilter !== "all" && obs.observation_type !== typeFilter) return false;
      if (statusFilter !== "all" && obs.status !== statusFilter) return false;
      if (!q) return true;
      const lbl = obs.primary_species_name || obs.detections?.[0]?.predicted_label || "";
      const hab = obs.habitat_name || obs.habitat_category || "";
      return (
        obs.observation_code.toLowerCase().includes(q) ||
        lbl.toLowerCase().includes(q) ||
        hab.toLowerCase().includes(q)
      );
    });
  }, [observations, query, typeFilter, statusFilter]);

  const filteredSpecies = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return species;
    return species.filter(
      (s) =>
        s.common_name.toLowerCase().includes(q) ||
        s.scientific_name.toLowerCase().includes(q) ||
        s.taxon_group.toLowerCase().includes(q)
    );
  }, [species, query]);

  const visibleObs = useMemo(() => filteredObs.slice(0, visibleLimit), [filteredObs, visibleLimit]);

  if (loading) return <LoadingState label="Loading research archive..." />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-5">
      <div className="snap-section space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ink">Research</h1>
            <p className="mt-1 text-xs text-inkMuted">
              Browse all recorded observations or the catalog of tracked wildlife species.
            </p>
          </div>

          <div role="tablist" aria-label="Research view" className="flex rounded-lg border border-line bg-surface p-1">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "observations"}
              onClick={() => setTab("observations")}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                tab === "observations" ? "bg-accentMuted text-accent" : "text-inkMuted hover:text-ink"
              }`}
            >
              Observations ({filteredObs.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "species"}
              onClick={() => setTab("species")}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                tab === "species" ? "bg-accentMuted text-accent" : "text-inkMuted hover:text-ink"
              }`}
            >
              Species Catalog ({filteredSpecies.length})
            </button>
          </div>
        </div>
        <PageHelp featureKey="research" />
      </div>

      {/* Filter toolbar */}
      <SmoothScrollSection snap={false} className="grid grid-cols-1 md:grid-cols-12 gap-3 rounded-xl border border-line bg-surface p-4 shadow-card items-center">
        <div className="relative md:col-span-5">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-inkDim" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSearchParams(e.target.value ? { q: e.target.value } : {});
            }}
            placeholder="Search by species, habitat, or record code..."
            aria-label="Filter observations or species"
            className="w-full rounded-lg border border-lineStrong bg-canvas py-2 pl-9 pr-8 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setSearchParams({});
              }}
              aria-label="Clear search text"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-inkDim hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <select
          aria-label="Filter by modality"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          disabled={tab !== "observations"}
          className="md:col-span-3 rounded-lg border border-lineStrong bg-canvas px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none disabled:opacity-40"
        >
          <option value="all">All Types</option>
          <option value="audio">Audio</option>
          <option value="image">Photo</option>
          <option value="fused">Paired (Audio + Photo)</option>
        </select>
        <select
          aria-label="Filter by classification"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          disabled={tab !== "observations"}
          className="md:col-span-3 rounded-lg border border-lineStrong bg-canvas px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none disabled:opacity-40"
        >
          <option value="all">All Outcomes</option>
          <option value="known_species">Known Species</option>
          <option value="unknown_candidate">Needs Review</option>
          <option value="uncertain">Uncertain</option>
          <option value="environmental_noise">Background Noise</option>
        </select>
        <div className="md:col-span-1 flex justify-end">
          <button
            type="button"
            disabled={!hasActiveFilters}
            onClick={clearFilters}
            className="w-full rounded-lg border border-lineStrong bg-surfaceAlt px-2.5 py-2 text-[11px] text-inkMuted hover:text-ink disabled:opacity-35"
          >
            Reset
          </button>
        </div>
      </SmoothScrollSection>

      <section className="snap-section">
        {tab === "observations" ? (
        filteredObs.length === 0 ? (
          <EmptyState
            title="No matching observations"
            description="Adjust or reset your filters, or upload a new wildlife recording or photo."
            action={
              hasActiveFilters ? (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="rounded-lg border border-accent/50 bg-accentMuted px-3.5 py-1.5 text-xs font-medium text-accent"
                >
                  Reset Filters
                </button>
              ) : (
                <Link
                  to="/validation-lab"
                  className="rounded-lg border border-accent/50 bg-accentMuted px-3.5 py-1.5 text-xs font-medium text-accent"
                >
                  Upload First Observation
                </Link>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-line bg-surface shadow-card">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-lineStrong text-[11px] uppercase tracking-wider text-inkDim">
                  <th className="py-3 px-4 font-medium">Observation</th>
                  <th className="py-3 px-4 font-medium">Outcome</th>
                  <th className="py-3 px-4 font-medium">
                    <span className="inline-flex items-center gap-1">
                      <span>Confidence</span>
                      <InfoTip
                        label="About Confidence"
                        text="Model certainty for the top prediction (0-100%)."
                      />
                    </span>
                  </th>
                  <th className="py-3 px-4 font-medium">
                    <span className="inline-flex items-center gap-1">
                      <span>Priority</span>
                      <InfoTip
                        label="About Priority Score"
                        text="0-100 review score combining uncertainty, recurrence, habitat importance, and cross-modal support."
                      />
                    </span>
                  </th>
                  <th className="py-3 px-4 font-medium">Location &amp; Date</th>
                  <th className="py-3 px-4 font-medium text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {visibleObs.map((obs) => (
                  <ObservationRow key={obs.id} obs={obs} />
                ))}
              </tbody>
            </table>
            {filteredObs.length > visibleLimit && (
              <div className="border-t border-line bg-surfaceAlt px-4 py-3 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                  className="rounded-lg border border-lineStrong bg-surface px-4 py-1.5 text-xs font-medium text-ink hover:border-accent/50"
                >
                  Show more ({filteredObs.length - visibleLimit} remaining)
                </button>
              </div>
            )}
          </div>
        )
      ) : filteredSpecies.length === 0 ? (
        <EmptyState
          title="No species match your search"
          description="Try searching by common name, scientific name, or group."
          action={
            hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="rounded-lg border border-accent/50 bg-accentMuted px-3.5 py-1.5 text-xs font-medium text-accent"
              >
                Reset Search
              </button>
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredSpecies.map((sp) => (
            <article
              key={sp.id}
              className="rounded-xl border border-line bg-surface p-4 shadow-card space-y-2 transition-colors hover:border-lineStrong"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">{sp.common_name}</h3>
                  <p className="text-xs italic text-inkMuted">{sp.scientific_name}</p>
                </div>
                <span className="rounded-full border border-accent/40 bg-accentMuted px-2.5 py-0.5 text-[10px] font-medium uppercase text-accent">
                  {sp.taxon_group}
                </span>
              </div>
              <div className="pt-2 border-t border-line flex items-center justify-between text-[11px] text-inkMuted">
                <span>Conservation: {sp.conservation_status}</span>
                <span>Habitat: {sp.typical_habitat || "Various"}</span>
              </div>
            </article>
          ))}
        </div>
      )}
      </section>
    </div>
  );
}
