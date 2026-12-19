import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  animate,
  motion,
  useInView,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform
} from "framer-motion";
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
import { ErrorState, LoadingState } from "../components/common/StateViews";

const TAXON_CARDS = [
  { key: "mammal", label: "Mammals", img: "/images/taxon-mammals.jpg" },
  { key: "bird", label: "Birds", img: "/images/taxon-birds.jpg" },
  { key: "reptile", label: "Reptiles", img: "/images/taxon-reptiles.jpg" },
  { key: "amphibian", label: "Amphibians", img: "/images/taxon-amphibians.jpg" },
  { key: "insect", label: "Insects", img: "/images/taxon-insects.jpg" },
  { key: "plant", label: "Plants", img: "/images/taxon-plants.jpg" }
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

const REVEAL_EASE = [0.22, 1, 0.36, 1];
const SPRING_SMOOTH = { type: "spring", stiffness: 230, damping: 26, mass: 0.7 };
const SPRING_INTERACT = { type: "spring", stiffness: 380, damping: 26 };
const VIEWPORT_ONCE = { once: true, amount: 0.14 };

function FluidScrollSection({ children, className = "", ariaLabel }) {
  const ref = useRef(null);
  const shouldReduceMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start 102%", "start 76%"]
  });
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 135,
    damping: 26,
    mass: 0.35
  });
  const y = useTransform(smoothProgress, [0, 1], [26, 0]);
  const scale = useTransform(smoothProgress, [0, 1], [0.976, 1]);
  const opacity = useTransform(smoothProgress, [0, 1], [0.35, 1]);

  return (
    <motion.section
      ref={ref}
      aria-label={ariaLabel}
      style={shouldReduceMotion ? undefined : { y, scale, opacity }}
      className={`${className} will-change-transform`}
    >
      {children}
    </motion.section>
  );
}

function AnimatedCounter({ value, suffix = "" }) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, amount: 0.3 });
  const shouldReduceMotion = useReducedMotion();
  const target = Number(value) || 0;
  const [display, setDisplay] = useState(shouldReduceMotion ? target : 0);

  useEffect(() => {
    if (shouldReduceMotion) {
      setDisplay(target);
      return;
    }
    if (!inView) return;
    const controls = animate(0, target, {
      duration: 0.85,
      ease: REVEAL_EASE,
      onUpdate: (latest) => setDisplay(Math.round(latest))
    });
    return () => controls.stop();
  }, [inView, target, shouldReduceMotion]);

  return (
    <span ref={ref}>
      {display}
      {suffix}
    </span>
  );
}

export default function Dashboard() {
  const [summary, setSummary] = useState(null);
  const [recent, setRecent] = useState([]);
  const [locations, setLocations] = useState([]);
  const [habitats, setHabitats] = useState([]);
  const [species, setSpecies] = useState([]);
  const [unknowns, setUnknowns] = useState([]);
  const [mapRange, setMapRange] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const heroRef = useRef(null);
  const shouldReduceMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ["start start", "end start"]
  });
  const smoothHeroProgress = useSpring(scrollYProgress, {
    stiffness: 115,
    damping: 26,
    mass: 0.32
  });
  const heroImgY = useTransform(smoothHeroProgress, [0, 1], [0, 56]);
  const heroImgScale = useTransform(smoothHeroProgress, [0, 1], [1.02, 1.12]);
  const heroTextY = useTransform(smoothHeroProgress, [0, 1], [0, 26]);
  const heroTextScale = useTransform(smoothHeroProgress, [0, 1], [1, 0.965]);
  const heroTextOpacity = useTransform(smoothHeroProgress, [0, 0.88], [1, 0.28]);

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

  const filteredLocations = useMemo(() => {
    if (mapRange === "all") return locations;
    const days = mapRange === "7d" ? 7 : 30;
    const cutoff = Date.now() - days * 86400000;
    return locations.filter((pt) => new Date(pt.observed_at).getTime() >= cutoff);
  }, [locations, mapRange]);

  // Real overall coverage = % of observations with assigned habitat coordinates / metadata
  const coveragePct = useMemo(() => {
    if (!summary?.total_observations) return 0;
    const withHabitat = recent.filter((o) => o.habitat_id !== null && o.habitat_id !== undefined).length;
    const denom = recent.length || summary.total_observations;
    return Math.round((withHabitat / denom) * 100);
  }, [recent, summary]);

  // Real taxon distribution counts from backend observations & species catalog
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

  // Real trend line grouped by day/hour from backend timestamps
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

  const gaugeData = [
    { name: "Covered", value: coveragePct },
    { name: "Remaining", value: Math.max(0, 100 - coveragePct) }
  ];

  const latestDiscovery = unknowns[0] || null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.25 }}
      className="pb-8"
    >
      {/* Hero section matching reference */}
      <section ref={heroRef} className="relative h-[320px] sm:h-[360px] w-full overflow-hidden bg-canvas">
        <motion.img
          src="/images/hero-leopard.jpg"
          alt="Indian leopard overlooking misty tropical forest"
          style={shouldReduceMotion ? undefined : { y: heroImgY, scale: heroImgScale }}
          className="absolute inset-0 h-full w-full object-cover object-right will-change-transform"
          onError={(e) => {
            e.currentTarget.style.display = "none";
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#090D0B] via-[#090D0B]/75 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#090D0B] via-transparent to-black/25" />

        <motion.div
          style={
            shouldReduceMotion
              ? undefined
              : { y: heroTextY, scale: heroTextScale, opacity: heroTextOpacity }
          }
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={SPRING_SMOOTH}
          className="relative z-10 flex h-full max-w-[1440px] flex-col justify-center px-5 lg:px-8 pt-12 will-change-transform"
        >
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
            <motion.div
              className="inline-block"
              whileHover={shouldReduceMotion ? undefined : { y: -2, scale: 1.02 }}
              whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
              transition={SPRING_INTERACT}
            >
              <Link
                to="/research"
                className="inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-xs font-semibold text-canvas transition-colors hover:bg-accent"
              >
                <span>Explore Research</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </motion.div>
          </div>
        </motion.div>
      </section>

      <div className="mx-auto max-w-[1440px] px-4 lg:px-7 -mt-6 relative z-20 space-y-4">
        {loading ? (
          <LoadingState label="Loading live biodiversity metrics..." />
        ) : error ? (
          <ErrorState message={error} onRetry={loadData} />
        ) : (
          <>
            {/* Horizontal stats bar */}
            <FluidScrollSection
              ariaLabel="Key biodiversity statistics"
              className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-line rounded-xl border border-line bg-surface/95 shadow-card backdrop-blur-sm"
            >
              {[
                {
                  icon: Leaf,
                  value: summary?.total_observations ?? 0,
                  suffix: "",
                  label: "Observations"
                },
                {
                  icon: PawPrint,
                  value: species.length,
                  suffix: "",
                  label: "Species Tracked"
                },
                {
                  icon: MapPin,
                  value: habitats.length,
                  suffix: "",
                  label: "Research Zones"
                },
                {
                  icon: Globe2,
                  value: coveragePct,
                  suffix: "%",
                  label: "Habitat Coverage"
                }
              ].map(({ icon: StatIcon, value, suffix, label }, idx) => (
                <motion.div
                  key={label}
                  initial={{ opacity: 0, y: 10 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={VIEWPORT_ONCE}
                  transition={{ ...SPRING_SMOOTH, delay: idx * 0.055 }}
                  className="flex items-center gap-3.5 px-5 py-4"
                >
                  <StatIcon className="h-5 w-5 text-accent shrink-0" />
                  <div>
                    <div className="text-xl font-bold text-ink tabular-nums">
                      <AnimatedCounter value={value} suffix={suffix} />
                    </div>
                    <div className="text-[11px] text-inkMuted">{label}</div>
                  </div>
                </motion.div>
              ))}
            </FluidScrollSection>

            {/* Main 2-column grid matching reference */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
              {/* Left 8 columns: Live Map + Species Distribution */}
              <div className="xl:col-span-8 space-y-4">
                <FluidScrollSection
                  className="rounded-xl border border-line bg-surface p-4 shadow-card transition-colors duration-200 hover:border-lineStrong"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                      <span className="h-2.5 w-2.5 rounded-full bg-accent" />
                      <span>Live Biodiversity Map</span>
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
                </FluidScrollSection>

                <FluidScrollSection
                  className="rounded-xl border border-line bg-surface p-4 shadow-card transition-colors duration-200 hover:border-lineStrong"
                >
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                      <Leaf className="h-4 w-4 text-accent" />
                      <span>Species Distribution</span>
                    </div>
                    {summary?.demo_observation_count > 0 && (
                      <span className="text-[10.5px] text-inkDim">
                        Includes {summary.demo_observation_count} demo record(s)
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    {TAXON_CARDS.map((taxon, idx) => (
                      <motion.div
                        key={taxon.key}
                        initial={{ opacity: 0, y: 14, scale: 0.97 }}
                        whileInView={{ opacity: 1, y: 0, scale: 1 }}
                        viewport={VIEWPORT_ONCE}
                        transition={{ ...SPRING_SMOOTH, delay: idx * 0.045 }}
                        whileHover={shouldReduceMotion ? undefined : { y: -3, scale: 1.015, transition: SPRING_INTERACT }}
                        whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
                      >
                        <Link
                          to={`/research?q=${encodeURIComponent(taxon.label)}`}
                          className="group block overflow-hidden rounded-lg border border-line bg-surfaceAlt transition-colors hover:border-accent/50"
                        >
                          <div className="aspect-[4/3] w-full overflow-hidden bg-canvas">
                            <img
                              src={taxon.img}
                              alt={taxon.label}
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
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
                      </motion.div>
                    ))}
                  </div>
                </FluidScrollSection>
              </div>

              {/* Right 4 columns: Biodiversity Insights + Recent Discoveries + Quick Actions */}
              <div className="xl:col-span-4 space-y-4">
                <FluidScrollSection
                  className="rounded-xl border border-line bg-surface p-4 shadow-card transition-colors duration-200 hover:border-lineStrong"
                >
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                      <BarChart3 className="h-4 w-4 text-accent" />
                      <span>Biodiversity Insights</span>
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
                </FluidScrollSection>

                {/* Recent Discoveries */}
                <FluidScrollSection
                  className="rounded-xl border border-line bg-surface p-4 shadow-card transition-colors duration-200 hover:border-lineStrong"
                >
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-ink">Recent Discoveries</h2>
                    <Link
                      to="/discovery-queue"
                      className="text-[11px] text-accent hover:underline"
                    >
                      Queue ({unknowns.length})
                    </Link>
                  </div>
                  {latestDiscovery ? (
                    <motion.div
                      whileHover={shouldReduceMotion ? undefined : { y: -2, scale: 1.01 }}
                      whileTap={shouldReduceMotion ? undefined : { scale: 0.99 }}
                      transition={SPRING_INTERACT}
                    >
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
                    </motion.div>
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
                </FluidScrollSection>

                {/* Quick Actions */}
                <FluidScrollSection
                  className="rounded-xl border border-line bg-surface p-4 shadow-card transition-colors duration-200 hover:border-lineStrong"
                >
                  <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
                    <Zap className="h-4 w-4 text-warn" />
                    <span>Quick Actions</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-2.5">
                    {[
                      { label: "Start a Survey", to: "/field-research", icon: Camera },
                      { label: "Explore Clusters", to: "/cluster-explorer", icon: Network },
                      { label: "Check Species", to: "/validation-lab", icon: Search },
                      { label: "View Trends", to: "/corridor-trends", icon: TrendingUp }
                    ].map(({ label, to, icon: Icon }, idx) => (
                      <motion.div
                        key={label}
                        initial={{ opacity: 0, y: 12, scale: 0.97 }}
                        whileInView={{ opacity: 1, y: 0, scale: 1 }}
                        viewport={VIEWPORT_ONCE}
                        transition={{ ...SPRING_SMOOTH, delay: idx * 0.05 }}
                        whileHover={shouldReduceMotion ? undefined : { y: -2, scale: 1.015, transition: SPRING_INTERACT }}
                        whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
                      >
                        <Link
                          to={to}
                          className="flex flex-col items-center justify-center gap-2 rounded-lg border border-line bg-surfaceAlt px-3 py-3.5 text-center text-[11.5px] font-medium text-inkMuted transition-colors hover:border-accent/50 hover:bg-surfaceHover hover:text-ink"
                        >
                          <Icon className="h-4 w-4 text-ink" />
                          <span>{label}</span>
                        </Link>
                      </motion.div>
                    ))}
                  </div>
                </FluidScrollSection>
              </div>
            </div>
          </>
        )}
      </div>
    </motion.div>
  );
}
