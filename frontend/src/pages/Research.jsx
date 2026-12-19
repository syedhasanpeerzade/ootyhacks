import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { Search } from "lucide-react";
import { fetchObservations } from "../services/observationService";
import { fetchSpecies } from "../services/dashboardService";
import { extractApiError } from "../services/api";
import { formatConfidence, formatCoordinates, formatDateTime, humanizeLabel } from "../utils/formatters";
import { PriorityBadge, StatusBadge } from "../components/common/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "../components/common/StateViews";

export default function Research() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get("q") || "";

  const shouldReduceMotion = useReducedMotion();
  const [tab, setTab] = useState("observations");
  const [query, setQuery] = useState(initialQuery);
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [observations, setObservations] = useState([]);
  const [species, setSpecies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    setQuery(searchParams.get("q") || "");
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
    loadData();
  }, [loadData]);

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

  if (loading) return <LoadingState label="Loading research archive..." />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-5"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Research</h1>
          <p className="mt-1 text-xs text-inkMuted">
            Search observations, species catalog records, and habitat zones directly from the database.
          </p>
        </div>

        <div className="flex rounded-lg border border-line bg-surface p-1">
          <button
            type="button"
            onClick={() => setTab("observations")}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
              tab === "observations" ? "bg-accentMuted text-accent" : "text-inkMuted hover:text-ink"
            }`}
          >
            Observations ({filteredObs.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("species")}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
              tab === "species" ? "bg-accentMuted text-accent" : "text-inkMuted hover:text-ink"
            }`}
          >
            Species Catalog ({filteredSpecies.length})
          </button>
        </div>
      </div>

      {/* Filter toolbar */}
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.99 }}
        whileInView={{ opacity: 1, y: 0, scale: 1 }}
        viewport={{ once: true, amount: 0.12 }}
        transition={{ type: "spring", stiffness: 230, damping: 26, mass: 0.7 }}
        className="grid grid-cols-1 md:grid-cols-12 gap-3 rounded-xl border border-line bg-surface p-4 shadow-card"
      >
        <div className="relative md:col-span-6">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-inkDim" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSearchParams(e.target.value ? { q: e.target.value } : {});
            }}
            placeholder="Filter by species, code, habitat, or taxon..."
            className="w-full rounded-lg border border-lineStrong bg-canvas py-2 pl-9 pr-3 text-xs text-ink placeholder:text-inkDim focus:border-accent focus:outline-none"
          />
        </div>
        <select
          aria-label="Filter by modality"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          disabled={tab !== "observations"}
          className="md:col-span-3 rounded-lg border border-lineStrong bg-canvas px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none disabled:opacity-40"
        >
          <option value="all">All Modalities</option>
          <option value="audio">Audio</option>
          <option value="image">Image</option>
          <option value="fused">Fused</option>
        </select>
        <select
          aria-label="Filter by classification"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          disabled={tab !== "observations"}
          className="md:col-span-3 rounded-lg border border-lineStrong bg-canvas px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none disabled:opacity-40"
        >
          <option value="all">All Classifications</option>
          <option value="known_species">Known Species</option>
          <option value="unknown_candidate">Unknown Candidate</option>
          <option value="uncertain">Uncertain</option>
          <option value="environmental_noise">Environmental Noise</option>
        </select>
      </motion.div>

      {tab === "observations" ? (
        filteredObs.length === 0 ? (
          <EmptyState title="No matching observations" description="Adjust your search or filters." />
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.99 }}
            whileInView={{ opacity: 1, y: 0, scale: 1 }}
            viewport={{ once: true, amount: 0.08 }}
            transition={{ type: "spring", stiffness: 230, damping: 26, mass: 0.7 }}
            className="overflow-x-auto rounded-xl border border-line bg-surface shadow-card"
          >
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-lineStrong text-[11px] uppercase tracking-wider text-inkDim">
                  <th className="py-3 px-4 font-medium">Code</th>
                  <th className="py-3 px-4 font-medium">Species / Label</th>
                  <th className="py-3 px-4 font-medium">Modality</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Confidence</th>
                  <th className="py-3 px-4 font-medium">Priority</th>
                  <th className="py-3 px-4 font-medium">Location</th>
                  <th className="py-3 px-4 font-medium">Observed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredObs.map((obs) => {
                  const lbl =
                    obs.primary_species_name ||
                    obs.detections?.[0]?.predicted_label ||
                    humanizeLabel(obs.status);
                  return (
                    <tr key={obs.id} className="hover:bg-surfaceHover transition-colors">
                      <td className="py-3 px-4 font-mono text-[11px] text-accent">
                        <Link to={`/evidence-inspector?id=${obs.id}`} className="hover:underline">
                          {obs.observation_code}
                        </Link>
                      </td>
                      <td className="py-3 px-4 font-medium text-ink">{lbl}</td>
                      <td className="py-3 px-4 uppercase text-[11px] text-inkMuted">{obs.observation_type}</td>
                      <td className="py-3 px-4"><StatusBadge status={obs.status} /></td>
                      <td className="py-3 px-4 font-mono text-inkMuted">{formatConfidence(obs.overall_confidence)}</td>
                      <td className="py-3 px-4"><PriorityBadge category={obs.priority_category} score={obs.priority_score} /></td>
                      <td className="py-3 px-4 text-inkMuted">
                        {obs.habitat_name || formatCoordinates(obs.latitude, obs.longitude)}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-inkDim">{formatDateTime(obs.observed_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </motion.div>
        )
      ) : filteredSpecies.length === 0 ? (
        <EmptyState title="No species match your search" />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredSpecies.map((sp, idx) => (
            <motion.article
              key={sp.id}
              initial={{ opacity: 0, y: 14, scale: 0.98 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={{ once: true, amount: 0.12 }}
              transition={{ type: "spring", stiffness: 230, damping: 25, mass: 0.7, delay: Math.min(idx * 0.04, 0.24) }}
              whileHover={shouldReduceMotion ? undefined : { y: -3, scale: 1.01 }}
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
                <span>Status: {sp.conservation_status}</span>
                <span>Habitat: {sp.typical_habitat || "Various"}</span>
              </div>
            </motion.article>
          ))}
        </div>
      )}
    </motion.div>
  );
}
