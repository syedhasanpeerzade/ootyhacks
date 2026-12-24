import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { animate, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  BarChart3,
  Binoculars,
  Camera,
  Leaf,
  MapPin,
  Network,
  PawPrint,
  Play,
  Search,
  TrendingUp,
  Upload,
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
  fetchSpecies,
  peekDashboardCache
} from "../services/dashboardService";
import { fetchUnknownCandidates } from "../services/discoveryService";
import { extractApiError } from "../services/api";
import { formatDateTime } from "../utils/formatters";
import { ObservationMap } from "../components/dashboard/ObservationMap";
import { TaxonCard } from "../components/dashboard/TaxonMedia";
import { ErrorState, InfoTip, LoadingState } from "../components/common/StateViews";
import { SmoothScrollSection } from "../components/common/SmoothScrollSection";

const HOVER_VIDEO_BY_TAXON = {
  "/images/taxon-mammals.jpg": "/video/taxon-mammals.mp4",
  "/images/taxon-birds.jpg": "/video/taxon-birds.mp4",
  "/images/taxon-reptiles.jpg": "/video/taxon-reptiles.mp4",
  "/images/taxon-amphibians.jpg": "/video/taxon-amphibians.mp4",
  "/images/taxon-insects.jpg": "/video/taxon-insects.mp4",
  "/images/taxon-plants.jpg": "/video/taxon-plants.mp4"
};

const TAXON_CARDS = [
  { key: "mammal", label: "Mammals", img: "/images/taxon-mammals.jpg", hoverVideoSrc: "/video/taxon-mammals.mp4" },
  { key: "bird", label: "Birds", img: "/images/taxon-birds.jpg", hoverVideoSrc: "/video/taxon-birds.mp4" },
  { key: "reptile", label: "Reptiles", img: "/images/taxon-reptiles.jpg", hoverVideoSrc: "/video/taxon-reptiles.mp4" },
  { key: "amphibian", label: "Amphibians", img: "/images/taxon-amphibians.jpg", hoverVideoSrc: "/video/taxon-amphibians.mp4" },
  { key: "insect", label: "Insects", img: "/images/taxon-insects.jpg", hoverVideoSrc: "/video/taxon-insects.mp4" },
  { key: "plant", label: "Plants", img: "/images/taxon-plants.jpg", hoverVideoSrc: "/video/taxon-plants.mp4" }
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
let hasPlayedCounterIntro = false;

const AnimatedCounter = memo(function AnimatedCounter({ value, suffix = "" }) {
  const ref = useRef(null);
  const shouldReduceMotion = useReducedMotion();
  const target = Number(value) || 0;
  const fromRef = useRef(hasPlayedCounterIntro ? target : 0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const from = fromRef.current;
    if (shouldReduceMotion || target === 0 || from === target) {
      el.textContent = `${target}${suffix}`;
      hasPlayedCounterIntro = true;
      fromRef.current = target;
      return undefined;
    }
    const controls = animate(from, target, {
      duration: 0.55,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => {
        if (ref.current) {
          ref.current.textContent = `${Math.round(latest)}${suffix}`;
        }
      },
      onComplete: () => {
        hasPlayedCounterIntro = true;
        fromRef.current = target;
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
  const [initialCache] = useState(() => peekDashboardCache());
  const [summary, setSummary] = useState(() => initialCache?.summary ?? null);
  const [recent, setRecent] = useState(() => (Array.isArray(initialCache?.recent) ? initialCache.recent : []));
  const [locations, setLocations] = useState(() => (Array.isArray(initialCache?.locations) ? initialCache.locations : []));
  const [habitats, setHabitats] = useState(() => (Array.isArray(initialCache?.habitats) ? initialCache.habitats : []));
  const [species, setSpecies] = useState(() => (Array.isArray(initialCache?.species) ? initialCache.species : []));
  const [unknowns, setUnknowns] = useState(() => (Array.isArray(initialCache?.unknowns) ? initialCache.unknowns : []));
  const [mapRange, setMapRange] = useState("all");
  const [showOnboarding, setShowOnboarding] = useState(() => {
    try {
      return window.localStorage.getItem("canopy_onboarding_v1") !== "dismissed";
    } catch {
      return true;
    }
  });
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState(null);
  const location = useLocation();
  const shouldReduceMotion = useReducedMotion();

  const loadData = useCallback(async (forceRefresh = false) => {
    if (!peekDashboardCache() || forceRefresh) {
      setLoading(true);
    }
    setError(null);
    try {
      const opts = forceRefresh ? { forceRefresh: true } : undefined;
      const [sumRes, recRes, locRes, habRes, spRes, unkRes] = await Promise.all([
        fetchDashboardSummary(opts),
        fetchRecentObservations(50, opts),
        fetchObservationLocations(200, opts),
        fetchHabitats(opts),
        fetchSpecies(opts),
        fetchUnknownCandidates(opts)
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
    if (!initialCache) {
      loadData();
    }
  }, [initialCache, loadData]);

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

  const totalObservations = summary?.total_observations ?? recent.length;
  const demoObservationCount = summary?.demo_observation_count ?? 0;
  const speciesTrackedCount = species.length > 0 ? species.length : (summary?.known_species_count ?? 0);
  const totalZones = habitats.length;
  const activeZones = useMemo(
    () => habitats.filter((h) => h?.status !== "inactive" && h?.is_active !== false).length,
    [habitats]
  );
  const unknownPendingCount = summary?.unknown_candidate_count ?? unknowns.length;
  const classifiedCount = useMemo(
    () => Object.values(taxonCounts).reduce((sum, n) => sum + n, 0),
    [taxonCounts]
  );
  const noiseCount = summary?.environmental_noise_count ?? 0;
  const breakdownText =
    noiseCount > 0
      ? `${classifiedCount} classified · ${unknownPendingCount} pending review · ${noiseCount} noise`
      : `${classifiedCount} classified · ${unknownPendingCount} pending review`;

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
      <section className="snap-section relative h-[188px] sm:h-[196px] xl:h-[202px] w-full overflow-hidden bg-[#090D0B]">
        <div className="pointer-events-none absolute inset-y-0 right-0 w-full md:w-[62%] xl:w-[56%] overflow-hidden">
          <img
            src="/images/hero-leopard.jpg"
            alt="Indian leopard overlooking misty tropical forest"
            decoding="async"
            className="h-full w-full object-cover object-[76%_52%]"
            onError={(e) => {
              e.currentTarget.style.display = "none";
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#090D0B] via-[#090D0B]/50 to-transparent" />
        </div>
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#090D0B] via-[#090D0B]/70 to-transparent md:via-transparent" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090D0B] via-transparent to-black/15" />

        <div className="relative z-10 flex h-full max-w-[1440px] flex-col justify-center px-5 lg:px-7 pb-3">
          <div className="mb-1 flex items-center gap-2 text-xs font-medium text-accent">
            <span>Canopy AI</span>
            <span className="h-[1.5px] w-8 bg-accent/80" />
          </div>
          <h1 className="text-2xl sm:text-4xl xl:text-[40px] font-bold tracking-tight leading-[1.06] text-ink">
            Beyond the <span className="text-accent">Canopy</span>
          </h1>
          <p className="mt-1 max-w-md text-xs sm:text-[13.5px] text-inkMuted leading-snug">
            Discover the biodiversity hidden in the Western Ghats.
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
            <Link
              to="/validation-lab"
              className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-canvas transition-colors hover:bg-accentHover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Upload Media</span>
            </Link>
            <Link
              to="/research"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/45 px-4 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-accent/60 hover:bg-black/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span>Species &amp; Records</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1440px] px-4 lg:px-7 -mt-5 relative z-20 space-y-2.5">
        {loading ? (
          <LoadingState label="Loading live biodiversity metrics..." />
        ) : error ? (
          <ErrorState message={error} onRetry={loadData} />
        ) : (
          <>
            {/* Horizontal 4-col KPI bar */}
            <section
              aria-label="Key biodiversity statistics"
              className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-line rounded-xl border border-line bg-surface/95 shadow-card backdrop-blur-sm"
            >
              <div className="flex items-center gap-3 px-4 py-2.5">
                <Binoculars className="h-5 w-5 text-accent shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-lg font-bold text-ink tabular-nums leading-none">
                      <AnimatedCounter value={totalObservations} />
                    </span>
                    {demoObservationCount > 0 && (
                      <span className="rounded-full border border-warn/40 bg-warn/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-warn">
                        Demo
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-1 text-[11px] text-inkMuted">
                    <span>Observations</span>
                    <InfoTip
                      label="About Observations"
                      text={`Total stored observations (${breakdownText}). Classified taxon cards plus pending reviews account for field wildlife detections.`}
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 px-4 py-2.5">
                <PawPrint className="h-5 w-5 text-accent shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-lg font-bold text-ink tabular-nums leading-none">
                    <AnimatedCounter value={speciesTrackedCount} />
                  </div>
                  <div className="mt-1 flex items-center gap-1 text-[11px] text-inkMuted">
                    <span>Species Tracked</span>
                    <InfoTip
                      label="About Species Tracked"
                      text={`${speciesTrackedCount} species in the catalog across ${classifiedCount} classified observations (${unknownPendingCount} pending review are excluded until verified).`}
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 px-4 py-2.5">
                <MapPin className="h-5 w-5 text-accent shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-lg font-bold text-ink tabular-nums leading-none">
                    {activeZones} / {totalZones}
                  </div>
                  <div className="mt-1 flex items-center gap-1 text-[11px] text-inkMuted">
                    <span>Active Zones</span>
                    <InfoTip
                      label="About Active Zones"
                      text="Active monitored Western Ghats research sites out of total registered habitat corridors."
                    />
                  </div>
                </div>
              </div>

              <Link
                to="/discovery-queue"
                className="group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surfaceHover/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
              >
                <Search className="h-5 w-5 text-accent shrink-0" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-lg font-bold text-ink tabular-nums leading-none">
                      <AnimatedCounter value={unknownPendingCount} />
                    </span>
                    {unknownPendingCount === 0 && (
                      <span className="text-[10.5px] text-inkMuted">No pending reviews</span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-1 text-[11px] text-inkMuted group-hover:text-ink">
                    <span>Unknowns Pending</span>
                    <ArrowRight className="h-3 w-3 text-accent transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </div>
                </div>
              </Link>
            </section>

            {showOnboarding && (
              <SmoothScrollSection
                snap={false}
                aria-label="First-time onboarding"
                className="rounded-xl border border-accent/35 bg-[linear-gradient(90deg,rgba(22,42,27,0.72)_0%,rgba(18,25,21,0.96)_40%,rgba(15,21,18,0.98)_100%)] px-3.5 py-2 shadow-card"
              >
                <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
                  <div className="flex items-start justify-between gap-3 lg:w-[210px] shrink-0">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accentMuted text-accent">
                        <Leaf className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div>
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-ink">
                          NEW TO CANOPY AI?
                        </div>
                        <div className="text-[11px] text-inkMuted">
                          Choose where to start:
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={dismissOnboarding}
                      aria-label="Dismiss welcome guide"
                      className="inline-flex lg:hidden items-center gap-1 rounded-md border border-lineStrong bg-surfaceAlt px-2 py-1 text-[11px] text-inkMuted hover:text-ink shrink-0"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                      <span>Dismiss</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2 flex-1">
                    <Link
                      to="/validation-lab"
                      className="group flex items-center justify-between gap-2 rounded-lg border border-line bg-surfaceAlt/90 px-3 py-1.5 transition-colors hover:border-accent/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-accent">
                          01 / GET STARTED
                        </div>
                        <div className="truncate text-xs font-semibold text-ink">
                          Analyze Field Media
                        </div>
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-inkMuted transition-transform group-hover:translate-x-0.5 group-hover:text-accent" aria-hidden="true" />
                    </Link>

                    <Link
                      to="/discovery-queue"
                      className="group flex items-center justify-between gap-2 rounded-lg border border-line bg-surfaceAlt/90 px-3 py-1.5 transition-colors hover:border-accent/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-inkMuted">
                          02 / REVIEW
                        </div>
                        <div className="truncate text-xs font-semibold text-ink">
                          Review Unknowns
                        </div>
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-inkMuted transition-transform group-hover:translate-x-0.5 group-hover:text-accent" aria-hidden="true" />
                    </Link>

                    <Link
                      to="/research"
                      className="group flex items-center justify-between gap-2 rounded-lg border border-line bg-surfaceAlt/90 px-3 py-1.5 transition-colors hover:border-accent/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-inkMuted">
                          03 / EXPLORE
                        </div>
                        <div className="truncate text-xs font-semibold text-ink">
                          Open Species &amp; Records
                        </div>
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-inkMuted transition-transform group-hover:translate-x-0.5 group-hover:text-accent" aria-hidden="true" />
                    </Link>
                  </div>

                  <button
                    type="button"
                    onClick={dismissOnboarding}
                    aria-label="Dismiss welcome guide"
                    className="hidden lg:inline-flex items-center gap-1 self-start rounded-md border border-lineStrong bg-surfaceAlt px-2.5 py-1 text-[11px] text-inkMuted hover:text-ink shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                    <span>Dismiss</span>
                  </button>
                </div>
              </SmoothScrollSection>
            )}

            {/* Species Distribution */}
            <SmoothScrollSection
              snap
              className="rounded-xl border border-line bg-surface p-3 shadow-card transition-colors duration-150 hover:border-lineStrong"
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[15px] sm:text-base font-semibold tracking-tight text-ink">
                  <span>Species Distribution</span>
                  <InfoTip
                    label="About Species Distribution"
                    text="Observation counts grouped by taxonomic category. Click any card to filter matching records in Species & Records."
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-inkMuted">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-lineStrong bg-surfaceAlt text-ink">
                      <Play className="h-2 w-2 fill-current translate-x-[0.5px]" aria-hidden="true" />
                    </span>
                    <span>Hover cards to preview</span>
                  </span>
                  <span aria-hidden="true" className="h-3 w-px bg-lineStrong" />
                  <span className="text-inkMuted">{breakdownText}</span>
                  {demoObservationCount > 0 && (
                    <>
                      <span aria-hidden="true" className="h-3 w-px bg-lineStrong" />
                      <span className="inline-flex items-center gap-1 text-inkMuted">
                        <span>Includes {demoObservationCount} demo record(s)</span>
                        <InfoTip
                          label="About Demo Records"
                          text="Includes baseline sample Western Ghats observations preloaded for platform exploration."
                        />
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {TAXON_CARDS.map((taxon) => (
                  <TaxonCard
                    key={taxon.key}
                    taxon={taxon}
                    count={taxonCounts[taxon.key]}
                    hoverVideoSrc={taxon.hoverVideoSrc ?? HOVER_VIDEO_BY_TAXON[taxon.img]}
                  />
                ))}
              </div>
            </SmoothScrollSection>

            {/* Secondary 2-column grid (Live Map + Insights / Discoveries / Quick Actions) */}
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
