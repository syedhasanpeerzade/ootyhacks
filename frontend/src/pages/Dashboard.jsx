import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { animate, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  BarChart3,
  Camera,
  Globe2,
  Leaf,
  MapPin,
  Network,
  PawPrint,
  Search,
  TrendingUp,
  X,
  Zap
} from "lucide-react";
import {
  Line,
  LineChart,
  Pie,
  PieChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import {
  fetchDashboardSummary,
  fetchHabitats,
  fetchObservationLocations,
  fetchRecentObservations,
  fetchSpecies
} from "../services/dashboardService";
import { fetchUnknownCandidates } from "../services/discoveryService";
import { extractApiError } from "../services/api";
import { formatDateTime } from "../utils/formatters";
import { ObservationMap } from "../components/dashboard/ObservationMap";
import { ErrorState, InfoTip, LoadingState } from "../components/common/StateViews";
import { SmoothScrollSection } from "../components/common/SmoothScrollSection";

const TAXON_CARDS = [
  { key: "mammal", label: "Mammals", img: "/images/taxon-mammals.jpg" },
  { key: "bird", label: "Birds", img: "/images/taxon-birds.jpg" },
  { key: "reptile", label: "Reptiles", img: "/images/taxon-reptiles.jpg" },
  { key: "amphibian", label: "Amphibians", img: "/images/taxon-amphibians.jpg" },
  { key: "insect", label: "Insects", img: "/images/taxon-insects.jpg" },
  { key: "plant", label: "Plants", img: "/images/taxon-plants.jpg" }
];

const QUICK_ACTIONS = [
  {
    label: "Start a Survey",
    hint: "Register new coordinates and habitat sites",
    to: "/field-research",
    icon: Camera
  },
  {
    label: "Explore Clusters",
    hint: "Group similar unfamiliar detections via DBSCAN",
    to: "/cluster-explorer",
    icon: Network
  },
  {
    label: "Check Species",
    hint: "Upload audio or camera-trap frames for analysis",
    to: "/validation-lab",
    icon: Search
  },
  {
    label: "View Trends",
    hint: "Inspect habitat zones and observation trends",
    to: "/corridor-trends",
    icon: TrendingUp
  }
];

const TOOLTIP_STYLE = {
  backgroundColor: "#121915",
  border: "1px solid #2B3D33",
  borderRadius: "8px",
  fontSize: "12px",
  color: "#F1F5F3"
};

function getRelativeTime(iso) {
  if (!iso) return "";
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(1, Math.round(diffMs / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

// Updates DOM text directly so animations never trigger React re-renders.
const AnimatedCounter = memo(function AnimatedCounter({ value, suffix = "" }) {
  const ref = useRef(null);
  const shouldReduceMotion = useReducedMotion();
  const target = Number(value) || 0;

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (shouldReduceMotion || target === 0) {
      el.textContent = `${target}${suffix}`;
      return undefined;
    }
    const controls = animate(0, target, {
      duration: 0.55,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => {
        if (ref.current) {
          ref.current.textContent = `${Math.round(latest)}${suffix}`;
        }
      }
    });
    return () => controls.stop();
  }, [target, suffix, shouldReduceMotion]);

  return (
    <span ref={ref}>
      {target}
      {suffix}
    </span>
  );
});

const InsightsCard = memo(function InsightsCard({ coveragePct, gaugeData, trendData }) {
  return (
    <section className="rounded-xl border border-line bg-surface p-4 shadow-card transition-colors duration-150 hover:border-lineStrong">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink">
          <BarChart3 className="h-4 w-4 text-accent" />
          <span>Biodiversity Insights</span>
          <InfoTip
            label="About Biodiversity Insights"
            text="Overall Coverage shows the share of observations linked to a habitat zone. Observations Trend tracks cumulative recordings over time."
          />
        </div>
        <Link
          to="/corridor-trends"
          className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
        >
          <span>View Details</span>
          <ArrowRight className="h-3 w-3" />
        </Link>
      </div>

      <div className="grid grid-cols-12 gap-3 items-center">
        <div className="col-span-5 flex flex-col items-center">
          <div className="relative h-28 w-28">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={gaugeData}
                  innerRadius={36}
                  outerRadius={48}
                  startAngle={90}
                  endAngle={-270}
                  dataKey="value"
                  stroke="none"
                  isAnimationActive={false}
                >
                  <Cell fill="#52D160" />
                  <Cell fill="#1E2B24" />
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex items-center justify-center text-lg font-bold text-ink">
              <AnimatedCounter value={coveragePct} suffix="%" />
            </div>
          </div>
          <span className="mt-1 text-[11px] text-inkMuted">Overall Coverage</span>
        </div>

        <div className="col-span-7">
          <div className="mb-1 text-[11px] text-inkMuted">Observations Trend</div>
          <div className="h-[115px]">
            {trendData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData}>
                  <XAxis
                    dataKey="label"
                    tick={{ fill: "#617068", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis hide />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Line
                    type="monotone"
                    dataKey="total"
                    name="Cumulative"
                    stroke="#52D160"
                    strokeWidth={2}
                    dot={{ r: 3, fill: "#52D160" }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-[11px] text-inkDim">
                No trend data yet
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
});

export default function Dashboard() {
  const [summary, setSummary] = useState(null);
  const [recent, setRecent] = useState([]);
  const [locations, setLocations] = useState([]);
  const [habitats, setHabitats] = useState([]);
  const [species, setSpecies] = useState([]);
  const [unknowns, setUnknowns] = useState([]);
  const [mapRange, setMapRange] = useState("all");
  const [showOnboarding, setShowOnboarding] = useState(() => {
    try {
      return window.localStorage.getItem("canopy_onboarding_v1") !== "dismissed";
    } catch {
      return true;
    }
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const location = useLocation();
  const shouldReduceMotion = useReducedMotion();

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumRes, recRes, locRes, habRes, spRes, unkRes] = await Promise.all([
        fetchDashboardSummary(),
        fetchRecentObservations(50),
        fetchObservationLocations(200),
        fetchHabitats(),
        fetchSpecies(),
        fetchUnknownCandidates()
      ]);
      setSummary(sumRes);
      setRecent(Array.isArray(recRes) ? recRes : []);
      setLocations(Array.isArray(locRes) ? locRes : []);
      setHabitats(Array.isArray(habRes) ? habRes : []);
      setSpecies(Array.isArray(spRes) ? spRes : []);
      setUnknowns(Array.isArray(unkRes) ? unkRes : []);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (loading) return;
    if (location.hash === "#live-map") {
      const el = document.getElementById("live-map");
      if (el) {
        el.scrollIntoView({
          behavior: shouldReduceMotion ? "auto" : "smooth",
          block: "start"
        });
      }
    }
  }, [loading, location.hash, shouldReduceMotion]);

  const filteredLocations = useMemo(() => {
    if (mapRange === "all") return locations;
    const days = mapRange === "7d" ? 7 : 30;
    const cutoff = Date.now() - days * 86400000;
    return locations.filter((pt) => new Date(pt.observed_at).getTime() >= cutoff);
  }, [locations, mapRange]);

  const coveragePct = useMemo(() => {
    if (!summary?.total_observations) return 0;
    const withHabitat = recent.filter((o) => o.habitat_id !== null && o.habitat_id !== undefined).length;
    const denom = recent.length || summary.total_observations;
    return Math.round((withHabitat / denom) * 100);
  }, [recent, summary]);

  const taxonCounts = useMemo(() => {
    const speciesMap = new Map(species.map((s) => [s.id, s.taxon_group?.toLowerCase()]));
    const counts = { mammal: 0, bird: 0, reptile: 0, amphibian: 0, insect: 0, plant: 0 };
    for (const obs of recent) {
      const tg = obs.primary_species_id ? speciesMap.get(obs.primary_species_id) : null;
      if (tg && tg in counts) {
        counts[tg] += 1;
        continue;
      }
      const lbl = (obs.detections?.[0]?.predicted_label || "").toLowerCase();
      if (/(deer|elephant|mammal|leopard|tahr)/.test(lbl)) counts.mammal += 1;
      else if (/(bird|owl|pitta|thrush|peafowl)/.test(lbl)) counts.bird += 1;
      else if (/(lizard|snake|reptile)/.test(lbl)) counts.reptile += 1;
      else if (/(frog|toad|amphibian)/.test(lbl)) counts.amphibian += 1;
      else if (/(butterfly|bee|insect)/.test(lbl)) counts.insect += 1;
      else if (/(plant|fern|tree)/.test(lbl)) counts.plant += 1;
    }
    return counts;
  }, [recent, species]);

  const trendData = useMemo(() => {
    if (!recent.length) return [];
    const buckets = new Map();
    const sorted = [...recent].sort(
      (a, b) => new Date(a.observed_at).getTime() - new Date(b.observed_at).getTime()
    );
    let running = 0;
    for (const obs of sorted) {
      const d = new Date(obs.observed_at);
      const key = `${d.toLocaleString(undefined, { month: "short" })} ${d.getDate()}`;
      running += 1;
      buckets.set(key, running);
    }
    return Array.from(buckets.entries()).map(([label, total]) => ({ label, total }));
  }, [recent]);

  const gaugeData = useMemo(
    () => [
      { name: "Covered", value: coveragePct },
      { name: "Remaining", value: Math.max(0, 100 - coveragePct) }
    ],
    [coveragePct]
  );

  const statItems = useMemo(
    () => [
      {
        icon: Leaf,
        value: summary?.total_observations ?? 0,
        suffix: "",
        label: "Observations",
        tip: "Total wildlife audio recordings, camera-trap images, and fused events stored in the database."
      },
      {
        icon: PawPrint,
        value: species.length,
        suffix: "",
        label: "Species Tracked",
        tip: "Known wildlife species currently registered in the platform taxonomy catalog."
      },
      {
        icon: MapPin,
        value: habitats.length,
        suffix: "",
        label: "Research Zones",
        tip: "Monitored ecological sites and habitat corridors (forest, wetland, grassland, buffer)."
      },
      {
        icon: Globe2,
        value: coveragePct,
        suffix: "%",
        label: "Habitat Coverage",
        tip: "Percentage of recent observations matched to a registered ecological habitat zone."
      }
    ],
    [summary?.total_observations, species.length, habitats.length, coveragePct]
  );

  const latestDiscovery = unknowns[0] || null;

  const dismissOnboarding = () => {
    setShowOnboarding(false);
    try {
      window.localStorage.setItem("canopy_onboarding_v1", "dismissed");
    } catch {
      // Ignore storage errors
    }
  };

  return (
    <div className="pb-8">
      {/* Hero section */}
      <section className="snap-section relative h-[320px] sm:h-[360px] w-full overflow-hidden bg-canvas">
        <img
          src="/images/hero-leopard.jpg"
          alt="Indian leopard overlooking misty tropical forest"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover object-right"
          onError={(e) => {
            e.currentTarget.style.display = "none";
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#090D0B] via-[#090D0B]/75 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#090D0B] via-transparent to-black/25" />

        <div className="relative z-10 flex h-full max-w-[1440px] flex-col justify-center px-5 lg:px-8 pt-12">
          <div className="mb-2 flex items-center gap-2 text-xs font-medium text-accent">
            <span className="h-[1.5px] w-4 bg-accent" />
            <span>Canopy ai</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-ink">
            Beyond the Canopy
          </h1>
          <p className="mt-2.5 max-w-md text-sm sm:text-[15px] text-inkMuted leading-relaxed">
            AI-powered biodiversity research &amp; conservation action.
          </p>
          <div className="mt-5">
            <Link
              to="/research"
              className="inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-xs font-semibold text-canvas transition-colors hover:bg-accent"
            >
              <span>Explore Research</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1440px] px-4 lg:px-7 -mt-6 relative z-20 space-y-4">
        {loading ? (
          <LoadingState label="Loading live biodiversity metrics..." />
        ) : error ? (
          <ErrorState message={error} onRetry={loadData} />
        ) : (
          <>
            {/* Horizontal stats bar */}
            <section
              aria-label="Key biodiversity statistics"
              className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-line rounded-xl border border-line bg-surface shadow-card"
            >
              {statItems.map(({ icon: StatIcon, value, suffix, label, tip }) => (
                <div key={label} className="flex items-center gap-3.5 px-5 py-4">
                  <StatIcon className="h-5 w-5 text-accent shrink-0" />
                  <div>
                    <div className="text-xl font-bold text-ink tabular-nums">
                      <AnimatedCounter value={value} suffix={suffix} />
                    </div>
                    <div className="flex items-center gap-1 text-[11px] text-inkMuted">
                      <span>{label}</span>
                      <InfoTip text={tip} label={`About ${label}`} />
                    </div>
                  </div>
                </div>
              ))}
            </section>

            {showOnboarding && (
              <SmoothScrollSection
                snap={false}
                aria-label="First-time onboarding"
                className="rounded-xl border border-accent/35 bg-surface p-4 shadow-card"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                      New to Canopy ai? Choose where to start
                    </div>
                    <p className="mt-1 text-xs text-inkMuted">
                      Canopy ai identifies wildlife from audio &amp; camera-trap photos, separates background noise, and groups unfamiliar detections for expert verification.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={dismissOnboarding}
                    aria-label="Dismiss welcome guide"
                    className="inline-flex items-center gap-1 rounded-lg border border-lineStrong bg-surfaceAlt px-2.5 py-1 text-[11px] text-inkMuted hover:text-ink"
                  >
                    <X className="h-3 w-3" />
                    <span>Dismiss</span>
                  </button>
                </div>

                <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  <Link
                    to="/validation-lab"
                    className="rounded-lg border border-line bg-surfaceAlt px-3.5 py-2.5 transition-colors hover:border-accent/50"
                  >
                    <div className="text-xs font-semibold text-ink">1. Analyze Field Media</div>
                    <div className="mt-0.5 text-[11px] text-inkMuted">
                      Upload wildlife audio or photos in Validation Lab
                    </div>
                  </Link>
                  <Link
                    to="/discovery-queue"
                    className="rounded-lg border border-line bg-surfaceAlt px-3.5 py-2.5 transition-colors hover:border-accent/50"
                  >
                    <div className="text-xs font-semibold text-ink">2. Review Unknowns</div>
                    <div className="mt-0.5 text-[11px] text-inkMuted">
                      Triage low-confidence wildlife in Discovery Queue
                    </div>
                  </Link>
                  <Link
                    to="/research"
                    className="rounded-lg border border-line bg-surfaceAlt px-3.5 py-2.5 transition-colors hover:border-accent/50"
                  >
                    <div className="text-xs font-semibold text-ink">3. Explore All Records</div>
                    <div className="mt-0.5 text-[11px] text-inkMuted">
                      Search observations &amp; species catalog in Research
                    </div>
                  </Link>
                </div>
              </SmoothScrollSection>
            )}

            {/* Main 2-column grid */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
              {/* Left 8 columns */}
              <div className="xl:col-span-8 space-y-4">
                <section
                  id="live-map"
                  className="snap-section scroll-mt-20 rounded-xl border border-line bg-surface p-4 shadow-card transition-colors duration-150 hover:border-lineStrong"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                      <span className="h-2.5 w-2.5 rounded-full bg-accent" />
                      <span>Live Biodiversity Map</span>
                      <InfoTip
                        label="About Live Biodiversity Map"
                        text="Shows geolocated field detections colored by taxonomic group or review status. Click any marker to inspect confidence and priority."
                      />
                    </div>
                    <select
                      aria-label="Filter map timeframe"
                      value={mapRange}
                      onChange={(e) => setMapRange(e.target.value)}
                      className="rounded-full border border-lineStrong bg-surfaceAlt px-3 py-1 text-[11px] text-inkMuted focus:border-accent focus:outline-none transition-colors"
                    >
                      <option value="all">All observations</option>
                      <option value="30d">Last 30 days</option>
                      <option value="7d">Last 7 days</option>
                    </select>
                  </div>
                  <ObservationMap locations={filteredLocations} heightClass="h-[310px]" />
                </section>

                <SmoothScrollSection
                  snap
                  className="rounded-xl border border-line bg-surface p-4 shadow-card transition-colors duration-150 hover:border-lineStrong"
                >
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                      <Leaf className="h-4 w-4 text-accent" />
                      <span>Species Distribution</span>
                      <InfoTip
                        label="About Species Distribution"
                        text="Observation counts grouped by taxonomic category. Click any group to filter matching records in Research."
                      />
                    </div>
                    {summary?.demo_observation_count > 0 && (
                      <span className="text-[10.5px] text-inkDim">
                        Includes {summary.demo_observation_count} demo record(s)
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    {TAXON_CARDS.map((taxon) => (
                      <Link
                        key={taxon.key}
                        to={`/research?q=${encodeURIComponent(taxon.label)}`}
                        className="group block overflow-hidden rounded-lg border border-line bg-surfaceAlt transition-colors hover:border-accent/50"
                      >
                        <div className="aspect-[4/3] w-full overflow-hidden bg-canvas">
                          <img
                            src={taxon.img}
                            alt={taxon.label}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                            onError={(e) => {
                              e.currentTarget.style.display = "none";
                            }}
                          />
                        </div>
                        <div className="px-2.5 py-2">
                          <div className="text-[12px] font-medium text-ink">{taxon.label}</div>
                          <div className="text-[11px] font-mono text-inkMuted">
                            {taxonCounts[taxon.key]} obs
                          </div>
                        </div>
                      </Link>
                    ))}
                  </div>
                </SmoothScrollSection>
              </div>

              {/* Right 4 columns */}
              <div className="xl:col-span-4 space-y-4">
                <InsightsCard
                  coveragePct={coveragePct}
                  gaugeData={gaugeData}
                  trendData={trendData}
                />

                {/* Recent Discoveries */}
                <SmoothScrollSection
                  snap={false}
                  className="rounded-xl border border-line bg-surface p-4 shadow-card transition-colors duration-150 hover:border-lineStrong"
                >
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-sm font-semibold text-ink">Recent Discoveries</h2>
                      <InfoTip
                        label="About Recent Discoveries"
                        text="Highlights the latest unidentified biological candidate awaiting expert verification (environmental noise is excluded)."
                      />
                    </div>
                    <Link
                      to="/discovery-queue"
                      className="text-[11px] text-accent hover:underline"
                    >
                      Queue ({unknowns.length})
                    </Link>
                  </div>
                  {latestDiscovery ? (
                    <Link
                      to="/discovery-queue"
                      className="flex items-center gap-3 rounded-lg border border-line bg-surfaceAlt p-2.5 transition-colors hover:border-accent/40"
                    >
                      <img
                        src={
                          latestDiscovery.modality === "audio"
                            ? "/images/taxon-mammals.jpg"
                            : "/images/taxon-insects.jpg"
                        }
                        alt="Candidate thumbnail"
                        loading="lazy"
                        decoding="async"
                        className="h-12 w-16 rounded-md object-cover shrink-0 bg-canvas"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium text-ink">
                          {latestDiscovery.predicted_label}
                        </div>
                        <div className="truncate text-[11px] text-inkMuted">
                          {latestDiscovery.habitat_category || "Field site"} ·{" "}
                          {getRelativeTime(latestDiscovery.observed_at)}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-accent/15 border border-accent/40 px-2.5 py-0.5 text-[10px] font-semibold text-accent">
                        New
                      </span>
                    </Link>
                  ) : (
                    <div className="rounded-lg border border-line bg-surfaceAlt p-4 text-xs text-inkMuted">
                      No unidentified candidates currently in queue.
                    </div>
                  )}
                  {recent[0] && (
                    <div className="mt-2 text-[10.5px] text-inkDim">
                      Last backend sync: {formatDateTime(recent[0].observed_at)}
                    </div>
                  )}
                </SmoothScrollSection>

                {/* Quick Actions */}
                <SmoothScrollSection
                  snap
                  className="rounded-xl border border-line bg-surface p-4 shadow-card transition-colors duration-150 hover:border-lineStrong"
                >
                  <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
                    <Zap className="h-4 w-4 text-warn" />
                    <span>Quick Actions</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-2.5">
                    {QUICK_ACTIONS.map(({ label, hint, to, icon: Icon }) => (
                      <Link
                        key={label}
                        to={to}
                        title={hint}
                        className="flex flex-col items-center justify-center gap-2 rounded-lg border border-line bg-surfaceAlt px-3 py-3.5 text-center text-[11.5px] font-medium text-inkMuted transition-colors hover:border-accent/50 hover:bg-surfaceHover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        <Icon className="h-4 w-4 text-ink" />
                        <span>{label}</span>
                      </Link>
                    ))}
                  </div>
                </SmoothScrollSection>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
