import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  Filter,
  Layers,
  MapPin,
  Radar,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  Upload
} from "lucide-react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis
} from "recharts";
import {
  Disclosure,
  EmptyState,
  ErrorState,
  InfoTip,
  LoadingState,
  NoticeBanner,
  PageHelp
} from "../components/common/StateViews";
import { extractApiError } from "../services/api";
import { ghostService } from "../services/ghostService";

const SECTION_TABS = [
  { id: "all", label: "All Sections" },
  { id: "overview", label: "A. Overview" },
  { id: "occupancy", label: "B. Species Occupancy" },
  { id: "alerts", label: "C. Ghost Alerts" },
  { id: "trends", label: "D. Ecological Trends" },
  { id: "priority-map", label: "E. Priority Map" },
  { id: "optimizer", label: "F. Field Optimizer" },
  { id: "validation", label: "G. Model Validation" }
];

const HASH_TO_TAB = {
  "#ghost-overview": "overview",
  "#ghost-occupancy": "occupancy",
  "#ghost-alerts": "alerts",
  "#ghost-trends": "trends",
  "#ghost-priority-map": "priority-map",
  "#ghost-optimizer": "optimizer",
  "#ghost-validation": "validation"
};

const CLASS_BADGE_STYLES = {
  POSSIBLE_GHOST_POPULATION: {
    label: "Possible Ghost Population",
    badge: "border-amber-400/40 bg-amber-400/15 text-amber-300",
    dot: "#FBBF24"
  },
  POSSIBLE_GENUINE_LOCAL_LOSS: {
    label: "Possible Genuine Local Loss",
    badge: "border-rose-400/40 bg-rose-400/15 text-rose-300",
    dot: "#FB7185"
  },
  DETECTION_UNCERTAINTY: {
    label: "Detection Uncertainty",
    badge: "border-sky-400/40 bg-sky-400/15 text-sky-300",
    dot: "#38BDF8"
  },
  STABLE_POPULATION: {
    label: "Stable Population",
    badge: "border-accent/40 bg-accent/15 text-accent",
    dot: "#52D160"
  }
};

function ClassBadge({ value }) {
  const cfg = CLASS_BADGE_STYLES[value] || {
    label: value || "Unknown",
    badge: "border-lineStrong bg-surfaceAlt text-inkMuted"
  };
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${cfg.badge}`}>
      {cfg.label}
    </span>
  );
}

function pct(v) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
  return `${(Number(v) * 100).toFixed(1)}%`;
}

function formatScore(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(1) : "—";
}

function SiteScatterTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const site = payload[0]?.payload;
  if (!site) return null;
  return (
    <div className="rounded-lg border border-[#24382C] bg-[#0D1511] p-2.5 text-xs shadow-lg space-y-1">
      <div className="font-semibold text-ink">
        {site.site_id} ({site.region} · {site.split})
      </div>
      <div className="text-inkMuted">
        Priority Rank #{site.priority_rank} · Score <span className="text-accent font-medium">{formatScore(site.site_priority_score)}</span>
      </div>
      <div className="text-inkMuted">
        Cost {site.audit_cost} units · Elevation {site.elevation_m}m · Isolation {Number(site.initial_isolation).toFixed(2)}
      </div>
    </div>
  );
}

export default function GhostPopulation() {
  const location = useLocation();
  const rootRef = useRef(null);
  const fileInputRef = useRef(null);
  const hasLoadedRef = useRef(false);
  const reqSeqRef = useRef(0);

  const [isActivated, setIsActivated] = useState(() => location.pathname === "/ghost-population");
  const [activeTab, setActiveTab] = useState("all");

  // Global cross-section filters
  const [regionFilter, setRegionFilter] = useState("");
  const [splitFilter, setSplitFilter] = useState("");
  const [speciesFilter, setSpeciesFilter] = useState("");
  const [waveFilter, setWaveFilter] = useState("");
  const [classFilter, setClassFilter] = useState("");

  // Primary data slices
  const [overview, setOverview] = useState(null);
  const [occupancy, setOccupancy] = useState(null);
  const [trends, setTrends] = useState(null);
  const [alertsData, setAlertsData] = useState(null);
  const [uncertainty, setUncertainty] = useState(null);
  const [validation, setValidation] = useState(null);
  const [fieldResults, setFieldResults] = useState(null);

  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [runningPipeline, setRunningPipeline] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
  const [statusNotice, setStatusNotice] = useState(null);

  // Selected species chart & site ID (derived cleanly so fresh optimization updates inspector immediately)
  const [chartSpeciesId, setChartSpeciesId] = useState("SP01");
  const [selectedSiteId, setSelectedSiteId] = useState(null);

  // Field MILP optimizer controls (kept as validated values without falsy || bugs)
  const [budgetInput, setBudgetInput] = useState("30");
  const [minPerRegionInput, setMinPerRegionInput] = useState("2");
  const [siteScope, setSiteScope] = useState("blind");
  const [weights, setWeights] = useState({
    occupancy_uncertainty: "0.25",
    genuine_local_loss_prob: "0.25",
    conservation_weight: "0.20",
    habitat_degradation: "0.15",
    detection_reliability_deficit: "0.15"
  });

  // Optional CSV staging upload state
  const [csvFileKey, setCsvFileKey] = useState("surveys");
  const [csvFile, setCsvFile] = useState(null);

  // Lazy-activate when route visits /ghost-population OR panel approaches viewport inside StackedWorkspace
  useEffect(() => {
    if (location.pathname === "/ghost-population") {
      setIsActivated(true);
    }
  }, [location.pathname]);

  useEffect(() => {
    if (isActivated || !rootRef.current || typeof IntersectionObserver === "undefined") return undefined;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setIsActivated(true);
          obs.disconnect();
        }
      },
      { rootMargin: "320px 0px" }
    );
    obs.observe(rootRef.current);
    return () => obs.disconnect();
  }, [isActivated]);

  // Honor Sidebar submenu hashes even if user narrowed view via section tabs
  useEffect(() => {
    if (!location.hash || !HASH_TO_TAB[location.hash]) return;
    setIsActivated(true);
    setActiveTab("all");
  }, [location.hash]);

  const loadAllData = useCallback(
    async ({ forceRefresh = false, signal } = {}) => {
      const seq = ++reqSeqRef.current;
      if (!hasLoadedRef.current) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }
      setError("");

      try {
        const filterParams = {
          ...(regionFilter ? { region: regionFilter } : {}),
          ...(splitFilter ? { split: splitFilter } : {}),
          ...(speciesFilter ? { species_id: speciesFilter } : {})
        };
        const occParams = {
          ...filterParams,
          ...(waveFilter ? { wave: waveFilter } : {}),
          ...(classFilter ? { classification: classFilter } : {}),
          limit: 160
        };
        const alertParams = {
          ...filterParams,
          ...(classFilter ? { classification: classFilter } : {}),
          limit: 100
        };

        const reqOpts = { forceRefresh, signal };
        const [ov, occ, tr, al, unc, val, fld] = await Promise.all([
          ghostService.getOverview(reqOpts),
          ghostService.getOccupancy(occParams, reqOpts),
          ghostService.getTrends(filterParams, reqOpts),
          ghostService.getAlerts(alertParams, reqOpts),
          ghostService.getUncertainty(reqOpts),
          ghostService.getValidation(reqOpts),
          ghostService.getFieldResults(
            {
              ...(regionFilter ? { region: regionFilter } : {}),
              ...(splitFilter ? { split: splitFilter } : {})
            },
            reqOpts
          )
        ]);

        if (signal?.aborted || seq !== reqSeqRef.current) return;

        hasLoadedRef.current = true;
        setOverview(ov);
        setOccupancy(occ);
        setTrends(tr);
        setAlertsData(al);
        setUncertainty(unc);
        setValidation(val);
        setFieldResults(fld);
      } catch (err) {
        if (err?.name === "CanceledError" || err?.code === "ERR_CANCELED" || signal?.aborted) return;
        if (seq !== reqSeqRef.current) return;
        setError(extractApiError(err, "Failed to load Ghost Population intelligence."));
      } finally {
        if (!signal?.aborted && seq === reqSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [regionFilter, splitFilter, speciesFilter, waveFilter, classFilter]
  );

  useEffect(() => {
    if (!isActivated) return undefined;
    const controller = new AbortController();
    loadAllData({ signal: controller.signal });
    return () => controller.abort();
  }, [isActivated, loadAllData]);

  useEffect(() => {
    if (speciesFilter) {
      setChartSpeciesId(speciesFilter);
    }
  }, [speciesFilter]);

  const validateControls = useCallback(() => {
    const bVal = Number(budgetInput);
    if (!budgetInput.trim() || !Number.isFinite(bVal) || bVal <= 0 || bVal > 500) {
      return { ok: false, message: "Total budget must be a number between 1 and 500." };
    }
    const minVal = Number(minPerRegionInput);
    if (!minPerRegionInput.trim() || !Number.isInteger(minVal) || minVal < 0 || minVal > 20) {
      return { ok: false, message: "Minimum sites per region must be a whole integer between 0 and 20." };
    }
    const parsedWeights = {};
    let weightSum = 0;
    for (const [k, raw] of Object.entries(weights)) {
      const wv = Number(raw);
      if (String(raw).trim() === "" || !Number.isFinite(wv) || wv < 0 || wv > 1) {
        return { ok: false, message: `Priority weight "${k.replace(/_/g, " ")}" must be between 0 and 1.` };
      }
      parsedWeights[k] = wv;
      weightSum += wv;
    }
    if (weightSum <= 0) {
      return { ok: false, message: "At least one priority weight must be greater than zero." };
    }
    return { ok: true, budget: bVal, minPerRegion: minVal, weights: parsedWeights };
  }, [budgetInput, minPerRegionInput, weights]);

  const handleRunFullPipeline = async () => {
    const valid = validateControls();
    if (!valid.ok) {
      setStatusNotice({ tone: "warn", title: "Invalid Input", text: valid.message });
      return;
    }
    setRunningPipeline(true);
    setStatusNotice(null);
    try {
      await ghostService.runAnalysis({
        budget: valid.budget,
        min_per_region: valid.minPerRegion,
        site_scope: siteScope,
        priority_weights: valid.weights
      });
      setStatusNotice({
        tone: "info",
        title: "Offline Pipeline Recomputed",
        text: "Detection probabilities, dynamic W0-W3 HMM occupancy estimates, alerts, and MILP site selection refreshed."
      });
      await loadAllData({ forceRefresh: true });
    } catch (err) {
      setStatusNotice({
        tone: "error",
        title: "Pipeline Error",
        text: extractApiError(err)
      });
    } finally {
      setRunningPipeline(false);
    }
  };

  const handleOptimizeSites = async (e) => {
    e?.preventDefault();
    const valid = validateControls();
    if (!valid.ok) {
      setStatusNotice({ tone: "warn", title: "Invalid Optimization Inputs", text: valid.message });
      return;
    }
    setOptimizing(true);
    setStatusNotice(null);
    try {
      const optRes = await ghostService.optimizeSites({
        budget: valid.budget,
        min_per_region: valid.minPerRegion,
        site_scope: siteScope,
        weights: valid.weights
      });
      await loadAllData({ forceRefresh: true });
      setStatusNotice({
        tone: optRes.status === "optimal" ? "info" : "warn",
        title: optRes.status === "optimal" ? "MILP Plan Updated" : "Constraint Warning",
        text: optRes.message
      });
    } catch (err) {
      setStatusNotice({
        tone: "error",
        title: "Optimization Failed",
        text: extractApiError(err)
      });
    } finally {
      setOptimizing(false);
    }
  };

  const handleImportCsv = async (e) => {
    e.preventDefault();
    if (!csvFile) return;
    const valid = validateControls();
    if (!valid.ok) {
      setStatusNotice({ tone: "warn", title: "Invalid Parameters", text: valid.message });
      return;
    }
    setImporting(true);
    setStatusNotice(null);

    const fd = new FormData();
    fd.append(csvFileKey, csvFile);
    try {
      await ghostService.importDatasets(fd);
    } catch (err) {
      setStatusNotice({
        tone: "error",
        title: "CSV Validation Rejected",
        text: extractApiError(err)
      });
      setImporting(false);
      return;
    }

    try {
      await ghostService.runAnalysis({
        budget: valid.budget,
        min_per_region: valid.minPerRegion,
        site_scope: siteScope,
        priority_weights: valid.weights
      });
      setStatusNotice({
        tone: "info",
        title: "CSV Staged & Pipeline Updated",
        text: `Imported ${csvFile.name} into Ghost Population working stage without altering original files.`
      });
      setCsvFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await loadAllData({ forceRefresh: true });
    } catch (err) {
      setStatusNotice({
        tone: "error",
        title: "Analysis Failed After CSV Import",
        text: extractApiError(err)
      });
    } finally {
      setImporting(false);
    }
  };

  const selectedSite = useMemo(() => {
    const sites = fieldResults?.sites || [];
    if (!sites.length) return null;
    if (selectedSiteId) {
      const match = sites.find((s) => s.site_id === selectedSiteId);
      if (match) return match;
    }
    return sites[0];
  }, [fieldResults, selectedSiteId]);

  const activeSpeciesTraj = useMemo(() => {
    const list = occupancy?.species_trajectories || [];
    if (!list.length) return null;
    return list.find((s) => s.species_id === chartSpeciesId) || list[0];
  }, [occupancy, chartSpeciesId]);

  const speciesChartData = useMemo(() => {
    if (!activeSpeciesTraj?.waves) return [];
    return activeSpeciesTraj.waves.map((w) => ({
      ...w,
      ciBand: [Number(w.mean_ci_low || 0), Number(w.mean_ci_high || 0)]
    }));
  }, [activeSpeciesTraj]);

  const regionalChartData = useMemo(() => {
    if (!trends?.regional_wave_trends) return [];
    const waves = ["W0", "W1", "W2", "W3"];
    return waves.map((w) => {
      const row = { wave: w };
      for (const reg of ["NORTH", "CENTRAL", "SOUTH"]) {
        const found = (trends.regional_wave_trends[reg] || []).find((x) => x.wave === w);
        if (found) {
          row[`${reg}_psi`] = found.estimated_occupancy;
          row[`${reg}_peff`] = found.mean_p_effective;
        }
      }
      return row;
    });
  }, [trends]);

  const calibrationChartData = useMemo(() => {
    return validation?.occupancy_model?.validation_metrics?.calibration_bins || [];
  }, [validation]);

  const scatterRegions = useMemo(() => {
    const sites = fieldResults?.sites || [];
    return {
      selected: sites.filter((s) => s.selected_for_audit),
      north: sites.filter((s) => !s.selected_for_audit && s.region === "NORTH"),
      central: sites.filter((s) => !s.selected_for_audit && s.region === "CENTRAL"),
      south: sites.filter((s) => !s.selected_for_audit && s.region === "SOUTH")
    };
  }, [fieldResults]);

  const inspectSite = useCallback((siteId) => {
    setSelectedSiteId(siteId);
    setActiveTab("all");
  }, []);

  const showSection = (id) => activeTab === "all" || activeTab === id;

  if (!isActivated || (loading && !overview)) {
    return (
      <div ref={rootRef}>
        <LoadingState label="Running Ghost Population sampling-bias & HMM occupancy engine..." />
      </div>
    );
  }

  if (error && !overview) {
    return (
      <div ref={rootRef}>
        <ErrorState message={error} onRetry={() => loadAllData({ forceRefresh: true })} />
      </div>
    );
  }

  const clsSummary = overview?.classification_summary || {};
  const headline = overview?.headline_metrics || {};
  const optPlan = fieldResults?.optimization || {};
  const dataQuality = validation?.data_quality || {};
  const occVal = validation?.occupancy_model?.validation_metrics || {};
  const detVal = validation?.detection_model?.validation_metrics || {};
  const activeWaveLabel = waveFilter || "W3";
  const displayedOccRows = (occupancy?.records || []).slice(0, 40);
  const displayedAlerts = (alertsData?.alerts || []).slice(0, 16);

  const valBarData = [
    { metric: "HMM AUC", score: Number(occVal.hmm_oof_auc_roc || 0), isPct: false },
    { metric: "Eco Prior AUC", score: Number(occVal.eco_prior_only_oof_auc || 0), isPct: false },
    { metric: "HMM Acc", score: Number(occVal.hmm_accuracy_at_0_5 || 0), isPct: true },
    { metric: "Naive Acc", score: Number(occVal.naive_detection_accuracy || 0), isPct: true },
    { metric: "Det AUC", score: Number(detVal.oof_auc_roc || 0), isPct: false }
  ];

  return (
    <div ref={rootRef} className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-accent/40 bg-accent/15 text-accent">
              <Radar className="h-4 w-4" aria-hidden="true" />
            </span>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-ink">
              Ghost Population Intelligence
            </h1>
            <span className="rounded-full border border-accent/35 bg-accent/10 px-2.5 py-0.5 text-[11px] font-medium text-accent">
              Offline HMM + MILP
            </span>
            {refreshing && (
              <span className="text-xs text-inkMuted animate-pulse" aria-live="polite">
                Updating filtered slice...
              </span>
            )}
          </div>
          <p className="mt-1.5 text-sm text-inkMuted max-w-3xl">
            Distinguish genuine ecological local disappearance from sampling-bias collapse across waves{" "}
            <span className="text-ink font-medium">W0–W3</span> using imperfect-detection dynamic occupancy
            modeling and constraint-verified field audit optimization.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <PageHelp featureKey="ghostPopulation" />
          <button
            type="button"
            onClick={handleRunFullPipeline}
            disabled={runningPipeline}
            className="inline-flex items-center gap-2 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-canvas hover:bg-accent/90 disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${runningPipeline ? "animate-spin" : ""}`} aria-hidden="true" />
            {runningPipeline ? "Recomputing..." : "Re-Run Offline Pipeline"}
          </button>
        </div>
      </div>

      {statusNotice && (
        <NoticeBanner tone={statusNotice.tone} title={statusNotice.title} onDismiss={() => setStatusNotice(null)}>
          {statusNotice.text}
        </NoticeBanner>
      )}

      {error && overview && (
        <NoticeBanner tone="warn" title="Filter Update Issue" onDismiss={() => setError("")}>
          {error}
        </NoticeBanner>
      )}

      {/* Honest CAL vs BLIND Guardrail Notice */}
      <NoticeBanner tone="info" title="CAL / BLIND Scientific Separation">
        {overview?.cal_blind_separation_rule ||
          "Models calibrate strictly on the labelled CAL sites via spatial GroupKFold. Zero BLIND labels exist or leak into inference."}
      </NoticeBanner>

      {/* Section Navigation Pills + Global Filters */}
      <div className="rounded-xl border border-line bg-surface p-3.5 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {SECTION_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === tab.id
                  ? "bg-accent text-canvas"
                  : "border border-line bg-surfaceAlt text-inkMuted hover:text-ink hover:border-lineStrong"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-2 border-t border-line">
          <div className="flex items-center gap-1.5 col-span-2 sm:col-span-1 text-xs text-inkMuted">
            <Filter className="h-3.5 w-3.5 text-accent shrink-0" aria-hidden="true" />
            <span>Global Filters</span>
            <InfoTip text="Filters slice Occupancy, Alerts, Trends (region/split/species), and Priority Map; Overview and Validation display global dataset totals." />
          </div>
          <select
            aria-label="Filter by region"
            value={regionFilter}
            onChange={(e) => setRegionFilter(e.target.value)}
            className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
          >
            <option value="">All Regions</option>
            <option value="NORTH">NORTH</option>
            <option value="CENTRAL">CENTRAL</option>
            <option value="SOUTH">SOUTH</option>
          </select>
          <select
            aria-label="Filter by split"
            value={splitFilter}
            onChange={(e) => setSplitFilter(e.target.value)}
            className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
          >
            <option value="">CAL + BLIND (All Sites)</option>
            <option value="CAL">CAL Only (Labelled)</option>
            <option value="BLIND">BLIND Only (Held-Out)</option>
          </select>
          <select
            aria-label="Filter by species"
            value={speciesFilter}
            onChange={(e) => setSpeciesFilter(e.target.value)}
            className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
          >
            <option value="">All Species</option>
            {(occupancy?.species_catalog || []).map((sp) => (
              <option key={sp.species_id} value={sp.species_id}>
                {sp.display_name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by wave"
            value={waveFilter}
            onChange={(e) => setWaveFilter(e.target.value)}
            className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
          >
            <option value="">W0–W3 Trajectory</option>
            <option value="W0">Wave W0</option>
            <option value="W1">Wave W1</option>
            <option value="W2">Wave W2</option>
            <option value="W3">Wave W3</option>
          </select>
          <select
            aria-label="Filter by classification"
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
          >
            <option value="">All Classifications</option>
            <option value="POSSIBLE_GHOST_POPULATION">Possible Ghost Population</option>
            <option value="POSSIBLE_GENUINE_LOCAL_LOSS">Possible Genuine Local Loss</option>
            <option value="DETECTION_UNCERTAINTY">Detection Uncertainty</option>
            <option value="STABLE_POPULATION">Stable Population</option>
          </select>
        </div>
      </div>

      {/* SECTION A: OVERVIEW */}
      {showSection("overview") && (
        <section id="ghost-overview" className="space-y-4">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="text-base font-semibold text-ink">A. Ghost Population Overview</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="rounded-xl border border-line bg-surface p-4">
              <div className="flex items-center justify-between text-xs text-inkMuted">
                <span>Monitoring Scope</span>
                <InfoTip text="Total sites evaluated across indicator species and survey waves W0-W3." />
              </div>
              <div className="mt-2 text-2xl font-semibold text-ink">
                {overview?.dataset_counts?.total_sites ?? "—"}{" "}
                <span className="text-xs font-normal text-inkMuted">sites</span>
              </div>
              <div className="mt-1 text-xs text-inkDim">
                {overview?.dataset_counts?.cal_sites ?? 0} CAL · {overview?.dataset_counts?.blind_sites ?? 0} BLIND ·{" "}
                {overview?.dataset_counts?.unique_surveys ?? 0} clean surveys
              </div>
            </div>

            <div className="rounded-xl border border-amber-400/30 bg-surface p-4">
              <div className="flex items-center justify-between text-xs text-amber-300">
                <span>Possible Ghost Populations</span>
                <InfoTip text="Species with high estimated occupancy probability (psi >= 0.45) despite sparse detections and reduced detection efficiency." />
              </div>
              <div className="mt-2 text-2xl font-semibold text-amber-300">
                {clsSummary.POSSIBLE_GHOST_POPULATION ?? 0}
              </div>
              <div className="mt-1 text-xs text-inkMuted">
                CAL: {overview?.split_breakdown?.CAL?.POSSIBLE_GHOST_POPULATION ?? 0} · BLIND:{" "}
                {overview?.split_breakdown?.BLIND?.POSSIBLE_GHOST_POPULATION ?? 0}
              </div>
            </div>

            <div className="rounded-xl border border-rose-400/30 bg-surface p-4">
              <div className="flex items-center justify-between text-xs text-rose-300">
                <span>Possible Genuine Losses</span>
                <InfoTip text="Site-species trajectories showing sustained dynamic occupancy drops beyond what sampling effort changes can explain." />
              </div>
              <div className="mt-2 text-2xl font-semibold text-rose-300">
                {clsSummary.POSSIBLE_GENUINE_LOCAL_LOSS ?? 0}
              </div>
              <div className="mt-1 text-xs text-inkMuted">
                CAL: {overview?.split_breakdown?.CAL?.POSSIBLE_GENUINE_LOCAL_LOSS ?? 0} · BLIND:{" "}
                {overview?.split_breakdown?.BLIND?.POSSIBLE_GENUINE_LOCAL_LOSS ?? 0}
              </div>
            </div>

            <div className="rounded-xl border border-accent/30 bg-surface p-4">
              <div className="flex items-center justify-between text-xs text-accent">
                <span>CAL Out-of-Fold Accuracy</span>
                <InfoTip text="Measured via 5-fold region-stratified spatial GroupKFold on labelled CAL sites with both detection and HMM occupancy refit per fold." />
              </div>
              <div className="mt-2 text-2xl font-semibold text-ink">
                {headline.cal_auc_roc ? `${headline.cal_auc_roc.toFixed(3)} AUC` : "—"}
              </div>
              <div className="mt-1 text-xs text-inkMuted">
                Brier: {headline.cal_brier_score?.toFixed(4) ?? "—"} · Uncertainty flags:{" "}
                {clsSummary.DETECTION_UNCERTAINTY ?? 0}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
            <div className="lg:col-span-2 rounded-xl border border-line bg-surface p-4 flex flex-col justify-between gap-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-accent">
                Bias-Corrected Signal vs Naive Counts (W0 → W3)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <div className="text-inkDim">Naive Detection W0</div>
                  <div className="mt-0.5 text-base font-semibold text-ink">{pct(headline.naive_occupancy_w0)}</div>
                </div>
                <div>
                  <div className="text-inkDim">Naive Detection W3</div>
                  <div className="mt-0.5 text-base font-semibold text-ink">{pct(headline.naive_occupancy_w3)}</div>
                </div>
                <div>
                  <div className="text-inkDim">HMM Occupancy W0</div>
                  <div className="mt-0.5 text-base font-semibold text-accent">{pct(headline.estimated_psi_w0)}</div>
                </div>
                <div>
                  <div className="text-inkDim">HMM Occupancy W3</div>
                  <div className="mt-0.5 text-base font-semibold text-accent">{pct(headline.estimated_psi_w3)}</div>
                </div>
              </div>
              <p className="text-xs text-inkMuted leading-relaxed">
                Naive detections include {pct(detVal.cal_false_positive_rate_when_absent)} CAL unoccupied false
                positives and under-effort sites; the dynamic HMM separates habitat extinction from effort collapses.
              </p>
            </div>

            <form
              onSubmit={handleImportCsv}
              className="rounded-xl border border-line bg-surface p-4 flex flex-col justify-between gap-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
                  <Upload className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  Stage Custom CSV Override
                </span>
                <InfoTip text="Optional: validate and stage a replacement CSV into an isolated temporary folder without touching original datasets." />
              </div>
              <div className="flex gap-2">
                <select
                  aria-label="Target CSV dataset table"
                  value={csvFileKey}
                  onChange={(e) => setCsvFileKey(e.target.value)}
                  className="rounded-lg border border-line bg-canvas px-2 py-1 text-xs text-ink"
                >
                  <option value="sites">sites.csv</option>
                  <option value="species">species.csv</option>
                  <option value="habitat_by_wave">habitat_by_wave.csv</option>
                  <option value="surveys">surveys.csv</option>
                  <option value="detector_outputs">detector_outputs.csv</option>
                </select>
                <input
                  ref={fileInputRef}
                  aria-label="Upload replacement CSV file"
                  type="file"
                  accept=".csv"
                  onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
                  className="block w-full text-[11px] text-inkMuted file:mr-2 file:rounded file:border-0 file:bg-surfaceAlt file:px-2 file:py-1 file:text-[11px] file:text-ink"
                />
              </div>
              <button
                type="submit"
                disabled={!csvFile || importing}
                className="rounded-lg border border-lineStrong bg-surfaceAlt px-3 py-1.5 text-xs font-medium text-ink hover:border-accent/60 disabled:opacity-50"
              >
                {importing ? "Validating & Staging..." : "Validate & Run on Staged CSV"}
              </button>
            </form>
          </div>
        </section>
      )}

      {/* SECTION B: SPECIES OCCUPANCY EXPLORER */}
      {showSection("occupancy") && (
        <section id="ghost-occupancy" className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-accent" aria-hidden="true" />
              <h2 className="text-base font-semibold text-ink">B. Species Occupancy Explorer (W0–W3)</h2>
            </div>
            <label className="flex items-center gap-2 text-xs">
              <span className="text-inkMuted">Chart Species:</span>
              <select
                aria-label="Select species for occupancy trajectory chart"
                value={activeSpeciesTraj?.species_id || chartSpeciesId}
                onChange={(e) => setChartSpeciesId(e.target.value)}
                className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
              >
                {(occupancy?.species_catalog || []).map((sp) => (
                  <option key={sp.species_id} value={sp.species_id}>
                    {sp.display_name} ({sp.guild})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 rounded-xl border border-line bg-surface p-4">
              <div className="mb-3">
                <h3 className="text-sm font-semibold text-ink">
                  {activeSpeciesTraj?.species_name || "Species Trajectory"} — Corrected ψ(t) vs Naive Rate & Detection Prob
                </h3>
                <p className="text-xs text-inkMuted">
                  Shaded band shows 95% joint parametric Monte Carlo credible interval across matched sites.
                </p>
              </div>

              {speciesChartData.length > 0 ? (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={speciesChartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="#1C2922" strokeDasharray="3 3" />
                      <XAxis dataKey="wave" stroke="#9AAFA2" fontSize={12} />
                      <YAxis domain={[0, 1]} stroke="#9AAFA2" fontSize={11} tickFormatter={(v) => `${Math.round(v * 100)}%`} />
                      <Tooltip
                        contentStyle={{ backgroundColor: "#0D1511", borderColor: "#24382C", fontSize: "12px" }}
                        formatter={(val) =>
                          Array.isArray(val) ? `${pct(val[0])} – ${pct(val[1])}` : typeof val === "number" ? pct(val) : val
                        }
                      />
                      <Legend wrapperStyle={{ fontSize: "12px" }} />
                      <Area
                        type="monotone"
                        dataKey="ciBand"
                        name="95% Credible Band"
                        stroke="none"
                        fill="#52D160"
                        fillOpacity={0.14}
                      />
                      <Line
                        type="monotone"
                        dataKey="mean_psi"
                        name="Estimated Occupancy ψ(t)"
                        stroke="#52D160"
                        strokeWidth={2.5}
                        dot={{ r: 4 }}
                      />
                      <Line
                        type="monotone"
                        dataKey="naive_detection_rate"
                        name="Naive Observed Rate"
                        stroke="#FBBF24"
                        strokeWidth={2}
                        strokeDasharray="4 4"
                      />
                      <Line
                        type="monotone"
                        dataKey="mean_p_effective"
                        name="Effective Detection p_eff"
                        stroke="#38BDF8"
                        strokeWidth={2}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState title="No trajectory points match active filters" />
              )}
            </div>

            <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
              <h3 className="text-sm font-semibold text-ink">Global Species Uncertainty Summary</h3>
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {(uncertainty?.species_uncertainty_summary || []).map((sp) => (
                  <button
                    key={sp.species_id}
                    type="button"
                    onClick={() => setChartSpeciesId(sp.species_id)}
                    className={`w-full text-left rounded-lg border p-2.5 transition-colors ${
                      (activeSpeciesTraj?.species_id || chartSpeciesId) === sp.species_id
                        ? "border-accent/60 bg-surfaceAlt"
                        : "border-line bg-canvas/50 hover:border-lineStrong"
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-ink">{sp.species_name}</span>
                      <span className="text-inkMuted">p_eff {pct(sp.mean_p_effective)}</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-inkDim">
                      <span>Ghost: {sp.ghost_population_sites} · Loss: {sp.genuine_loss_sites}</span>
                      <span>CI width: {pct(sp.mean_ci_width)}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-surface overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-line">
              <span className="text-xs font-semibold text-ink">
                Site-Species Trajectories ({occupancy?.total_matching_records ?? 0} matched)
              </span>
              <span className="text-[11px] text-inkDim">
                Showing top {displayedOccRows.length} of {occupancy?.total_matching_records ?? 0} ranked by priority
              </span>
            </div>
            {displayedOccRows.length > 0 ? (
              <div className="overflow-x-auto max-h-80">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-surfaceAlt text-inkMuted border-b border-line">
                    <tr>
                      <th className="px-3.5 py-2.5">Site / Split</th>
                      <th className="px-3.5 py-2.5">Species</th>
                      <th className="px-3.5 py-2.5">{waveFilter ? `ψ (${activeWaveLabel})` : "ψ W0 → W3"}</th>
                      <th className="px-3.5 py-2.5">95% CI ({activeWaveLabel})</th>
                      <th className="px-3.5 py-2.5">p_eff ({activeWaveLabel})</th>
                      <th className="px-3.5 py-2.5">Classification</th>
                      <th className="px-3.5 py-2.5 text-right">Priority</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {displayedOccRows.map((rec) => (
                      <tr key={`${rec.site_id}-${rec.species_id}-${rec.wave || "pair"}`} className="hover:bg-surfaceHover/40">
                        <td className="px-3.5 py-2 font-medium text-ink whitespace-nowrap">
                          {rec.site_id}{" "}
                          <span className="text-[10px] text-inkDim">
                            ({rec.region} · {rec.split})
                          </span>
                        </td>
                        <td className="px-3.5 py-2 text-inkMuted whitespace-nowrap">{rec.species_name}</td>
                        <td className="px-3.5 py-2 text-ink whitespace-nowrap">
                          {rec.psi_t !== undefined ? pct(rec.psi_t) : `${pct(rec.psi_w0)} → ${pct(rec.psi_w3)}`}
                        </td>
                        <td className="px-3.5 py-2 text-inkMuted whitespace-nowrap">
                          [{pct(rec.ci_low)}, {pct(rec.ci_high)}]
                        </td>
                        <td className="px-3.5 py-2 text-sky-300 whitespace-nowrap">
                          {pct(rec.p_effective_w3 ?? rec.p_effective)}
                        </td>
                        <td className="px-3.5 py-2 whitespace-nowrap">
                          <ClassBadge value={rec.classification} />
                        </td>
                        <td className="px-3.5 py-2 text-right font-semibold text-accent">
                          {formatScore(rec.priority_score)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-4">
                <EmptyState title="No occupancy records match active filters" />
              </div>
            )}
          </div>
        </section>
      )}

      {/* SECTION C: GHOST POPULATION ALERTS */}
      {showSection("alerts") && (
        <section id="ghost-alerts" className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-300" aria-hidden="true" />
              <h2 className="text-base font-semibold text-ink">C. Ghost Population &amp; Ecological Alerts</h2>
            </div>
            <span className="text-xs text-inkMuted">
              Showing {displayedAlerts.length} of {alertsData?.total_matching_alerts ?? 0} actionable alerts
            </span>
          </div>

          {displayedAlerts.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {displayedAlerts.map((al) => (
                <div
                  key={`${al.site_id}-${al.species_id}`}
                  className="rounded-xl border border-line bg-surface p-4 space-y-2.5 flex flex-col justify-between"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-sm font-semibold text-ink">{al.species_name}</span>
                        <span className="ml-2 text-xs text-inkMuted">
                          {al.site_id} · {al.region} ({al.split})
                        </span>
                      </div>
                      <ClassBadge value={al.classification} />
                    </div>

                    <div className="grid grid-cols-4 gap-2 rounded-lg border border-line bg-surfaceAlt px-3 py-2 text-[11px]">
                      <div>
                        <div className="text-inkDim">ψ(W0→W3)</div>
                        <div className="font-semibold text-ink">
                          {pct(al.psi_w0)}→{pct(al.psi_w3)}
                        </div>
                      </div>
                      <div>
                        <div className="text-inkDim">p_eff W3</div>
                        <div className="font-semibold text-sky-300">{pct(al.p_effective_w3)}</div>
                      </div>
                      <div>
                        <div className="text-inkDim">Obs W0→W3</div>
                        <div className="font-semibold text-amber-300">
                          {al.observed_detections_w0}→{al.observed_detections_w3}
                        </div>
                      </div>
                      <div>
                        <div className="text-inkDim">Priority</div>
                        <div className="font-semibold text-accent">{formatScore(al.priority_score)}/100</div>
                      </div>
                    </div>

                    <p className="text-xs text-inkMuted leading-relaxed">{al.explanation}</p>
                  </div>

                  <div className="border-t border-line pt-2 text-[11px] text-ink">
                    <span className="font-semibold text-accent">Action: </span>
                    <span className="text-inkMuted">{al.recommended_action}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="No non-stable alerts match the active filters" />
          )}
        </section>
      )}

      {/* SECTION D: ECOLOGICAL TRENDS */}
      {showSection("trends") && (
        <section id="ghost-trends" className="space-y-4">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="text-base font-semibold text-ink">
              D. Ecological Trends: Observed Detections vs Estimated Occupancy &amp; Canopy
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-line bg-surface p-4">
              <h3 className="text-sm font-semibold text-ink">Wave Trends: True Occupancy vs Detection &amp; Canopy</h3>
              <p className="text-xs text-inkMuted mb-3">
                Compares naive detection rate against HMM occupancy ψ(t), effective detection p_eff, and canopy fraction.
              </p>
              {trends?.overall_wave_trends?.length ? (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trends.overall_wave_trends} margin={{ top: 8, right: 14, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="#1C2922" strokeDasharray="3 3" />
                      <XAxis dataKey="wave" stroke="#9AAFA2" fontSize={12} />
                      <YAxis domain={[0, 1]} stroke="#9AAFA2" fontSize={11} tickFormatter={(v) => `${Math.round(v * 100)}%`} />
                      <Tooltip
                        contentStyle={{ backgroundColor: "#0D1511", borderColor: "#24382C", fontSize: "12px" }}
                        formatter={(v) => pct(v)}
                      />
                      <Legend wrapperStyle={{ fontSize: "11.5px" }} />
                      <Line type="monotone" dataKey="estimated_occupancy" name="Estimated ψ(t)" stroke="#52D160" strokeWidth={2.5} />
                      <Line type="monotone" dataKey="naive_detection_rate" name="Naive Rate" stroke="#FBBF24" strokeDasharray="4 4" strokeWidth={2} />
                      <Line type="monotone" dataKey="mean_p_effective" name="Detection Prob p_eff" stroke="#38BDF8" strokeWidth={2} />
                      <Line type="monotone" dataKey="mean_canopy_fraction" name="Canopy Fraction" stroke="#A78BFA" strokeWidth={1.75} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState title="No wave trend data for selected filters" />
              )}
            </div>

            <div className="rounded-xl border border-line bg-surface p-4">
              <h3 className="text-sm font-semibold text-ink">Regional Comparison: NORTH vs CENTRAL vs SOUTH</h3>
              <p className="text-xs text-inkMuted mb-3">
                Highlights where NORTH effort declines divergence vs CENTRAL habitat-driven occupancy loss.
              </p>
              {regionalChartData.length > 0 ? (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={regionalChartData} margin={{ top: 8, right: 14, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="#1C2922" strokeDasharray="3 3" />
                      <XAxis dataKey="wave" stroke="#9AAFA2" fontSize={12} />
                      <YAxis domain={[0, 1]} stroke="#9AAFA2" fontSize={11} tickFormatter={(v) => `${Math.round(v * 100)}%`} />
                      <Tooltip
                        contentStyle={{ backgroundColor: "#0D1511", borderColor: "#24382C", fontSize: "12px" }}
                        formatter={(v) => pct(v)}
                      />
                      <Legend wrapperStyle={{ fontSize: "11.5px" }} />
                      <Line type="monotone" dataKey="NORTH_psi" name="NORTH ψ" stroke="#38BDF8" strokeWidth={2.2} />
                      <Line type="monotone" dataKey="CENTRAL_psi" name="CENTRAL ψ" stroke="#FB7185" strokeWidth={2.2} />
                      <Line type="monotone" dataKey="SOUTH_psi" name="SOUTH ψ" stroke="#52D160" strokeWidth={2.2} />
                      <Line type="monotone" dataKey="NORTH_peff" name="NORTH p_eff" stroke="#38BDF8" strokeDasharray="4 4" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState title="No regional comparison data for selected filters" />
              )}
            </div>
          </div>
        </section>
      )}

      {/* SECTION E: INVESTIGATION PRIORITY MAP */}
      {showSection("priority-map") && (
        <section id="ghost-priority-map" className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-accent" aria-hidden="true" />
                <h2 className="text-base font-semibold text-ink">E. Investigation Priority Ecological Coordinate Map</h2>
              </div>
              <p className="text-[11px] text-inkDim">
                sites.csv records elevation (m) &amp; isolation index (no GPS coordinates); click a point or pick a site to inspect.
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs">
              <span className="text-inkMuted">Inspect Site:</span>
              <select
                aria-label="Inspect site priority details"
                value={selectedSite?.site_id || ""}
                onChange={(e) => setSelectedSiteId(e.target.value)}
                className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
              >
                {(fieldResults?.sites || []).map((s) => (
                  <option key={s.site_id} value={s.site_id}>
                    #{s.priority_rank} {s.site_id} ({s.region} · {s.split} · {formatScore(s.site_priority_score)})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 rounded-xl border border-line bg-surface p-4">
              {(fieldResults?.sites || []).length > 0 ? (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart margin={{ top: 12, right: 16, bottom: 12, left: 4 }}>
                      <CartesianGrid stroke="#1C2922" strokeDasharray="3 3" />
                      <XAxis
                        type="number"
                        dataKey="initial_isolation"
                        name="Isolation Index"
                        domain={[0, 1]}
                        stroke="#9AAFA2"
                        fontSize={11}
                        label={{ value: "Isolation Index", position: "insideBottom", offset: -4, fill: "#9AAFA2", fontSize: 11 }}
                      />
                      <YAxis type="number" dataKey="elevation_m" name="Elevation (m)" stroke="#9AAFA2" fontSize={11} />
                      <ZAxis type="number" dataKey="site_priority_score" range={[45, 220]} name="Priority Score" />
                      <Tooltip cursor={{ strokeDasharray: "3 3" }} content={<SiteScatterTooltip />} />
                      <Legend wrapperStyle={{ fontSize: "11.5px" }} />
                      <Scatter
                        name="MILP Selected Audit"
                        data={scatterRegions.selected}
                        fill="#52D160"
                        onClick={(node) => {
                          const sid = node?.payload?.site_id || node?.site_id;
                          if (sid) setSelectedSiteId(sid);
                        }}
                      />
                      <Scatter
                        name="NORTH (Unselected)"
                        data={scatterRegions.north}
                        fill="#38BDF8"
                        fillOpacity={0.65}
                        onClick={(node) => {
                          const sid = node?.payload?.site_id || node?.site_id;
                          if (sid) setSelectedSiteId(sid);
                        }}
                      />
                      <Scatter
                        name="CENTRAL (Unselected)"
                        data={scatterRegions.central}
                        fill="#FB7185"
                        fillOpacity={0.65}
                        onClick={(node) => {
                          const sid = node?.payload?.site_id || node?.site_id;
                          if (sid) setSelectedSiteId(sid);
                        }}
                      />
                      <Scatter
                        name="SOUTH (Unselected)"
                        data={scatterRegions.south}
                        fill="#FBBF24"
                        fillOpacity={0.65}
                        onClick={(node) => {
                          const sid = node?.payload?.site_id || node?.site_id;
                          if (sid) setSelectedSiteId(sid);
                        }}
                      />
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState title="No sites match active filters" />
              )}
            </div>

            <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-ink">
                  {selectedSite ? `${selectedSite.site_id} Inspector` : "Select a Site"}
                </h3>
                {selectedSite?.selected_for_audit && (
                  <span className="rounded-full border border-accent/40 bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">
                    MILP Selected
                  </span>
                )}
              </div>

              {selectedSite ? (
                <div className="space-y-2.5 text-xs">
                  <div className="grid grid-cols-2 gap-2 rounded-lg border border-line bg-surfaceAlt p-2.5">
                    <div>
                      <div className="text-inkDim">Region / Split</div>
                      <div className="font-semibold text-ink">
                        {selectedSite.region} · {selectedSite.split}
                      </div>
                    </div>
                    <div>
                      <div className="text-inkDim">Priority Rank</div>
                      <div className="font-semibold text-accent">
                        #{selectedSite.priority_rank} ({formatScore(selectedSite.site_priority_score)}/100)
                      </div>
                    </div>
                    <div>
                      <div className="text-inkDim">Audit Cost</div>
                      <div className="font-semibold text-ink">{selectedSite.audit_cost} units</div>
                    </div>
                    <div>
                      <div className="text-inkDim">Canopy W0→W3</div>
                      <div className="font-semibold text-ink">
                        {pct(selectedSite.canopy_w0)} → {pct(selectedSite.canopy_w3)}
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-inkDim">
                    Top Species Alerts at {selectedSite.site_id}
                  </div>
                  <div className="space-y-1.5">
                    {(selectedSite.top_species_alerts || []).map((sp) => (
                      <div key={sp.species_id} className="rounded-lg border border-line bg-canvas/50 p-2">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-ink">{sp.species_name}</span>
                          <span className="text-accent font-semibold">{formatScore(sp.priority_score)}</span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-inkMuted">
                          <ClassBadge value={sp.classification} />
                          <span>ψ W3: {pct(sp.psi_w3)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <EmptyState title="Click a site scatter marker or pick a site to inspect its drivers" />
              )}
            </div>
          </div>
        </section>
      )}

      {/* SECTION F: FIELD VERIFICATION OPTIMIZER */}
      {showSection("optimizer") && (
        <section id="ghost-optimizer" className="space-y-4">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="text-base font-semibold text-ink">
              F. Constrained MILP Field Verification Optimizer (HiGHS Solver)
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <form onSubmit={handleOptimizeSites} className="rounded-xl border border-line bg-surface p-4 space-y-3.5">
              <div className="space-y-2.5">
                <label className="block text-xs">
                  <span className="text-inkMuted">Total Field Budget (Cost Units)</span>
                  <input
                    type="number"
                    min="1"
                    max="500"
                    step="1"
                    value={budgetInput}
                    onChange={(e) => setBudgetInput(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-1.5 text-sm text-ink focus:border-accent focus:outline-none"
                  />
                </label>

                <label className="block text-xs">
                  <span className="text-inkMuted">Minimum Sites Required per Region (N / C / S)</span>
                  <input
                    type="number"
                    min="0"
                    max="20"
                    step="1"
                    value={minPerRegionInput}
                    onChange={(e) => setMinPerRegionInput(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-1.5 text-sm text-ink focus:border-accent focus:outline-none"
                  />
                </label>

                <label className="block text-xs">
                  <span className="text-inkMuted">Candidate Site Scope</span>
                  <select
                    value={siteScope}
                    onChange={(e) => setSiteScope(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-1.5 text-sm text-ink focus:border-accent focus:outline-none"
                  >
                    <option value="blind">BLIND Sites Only (Recommended Audit)</option>
                    <option value="all">All 120 Sites (CAL + BLIND)</option>
                    <option value="cal">CAL Sites Only</option>
                  </select>
                </label>
              </div>

              <Disclosure label="Priority Factor Weights" summary="Customize 5 scoring weights">
                <div className="space-y-2 text-xs">
                  {Object.entries(weights).map(([k, val]) => (
                    <label key={k} className="flex items-center justify-between gap-2">
                      <span className="text-inkMuted capitalize">{k.replace(/_/g, " ")}</span>
                      <input
                        type="number"
                        step="0.05"
                        min="0"
                        max="1"
                        value={val}
                        onChange={(e) => setWeights((prev) => ({ ...prev, [k]: e.target.value }))}
                        className="w-20 rounded border border-line bg-canvas px-2 py-1 text-right text-ink"
                      />
                    </label>
                  ))}
                  {fieldResults?.priority_weights && (
                    <div className="pt-1 border-t border-line text-[11px] text-inkDim">
                      Normalized active weights sum to 1.00.
                    </div>
                  )}
                </div>
              </Disclosure>

              <button
                type="submit"
                disabled={optimizing}
                className="w-full rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-canvas hover:bg-accent/90 disabled:opacity-60 transition-colors"
              >
                {optimizing ? "Solving Integer Program..." : "Optimize Field Site Selection"}
              </button>
            </form>

            <div className="lg:col-span-2 rounded-xl border border-line bg-surface p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    Optimal Deployment Plan ({optPlan.selected_count ?? 0} Sites Selected)
                  </h3>
                  <p className="text-xs text-inkMuted">{optPlan.message}</p>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                    optPlan.constraints_satisfied?.all_satisfied
                      ? "border-accent/40 bg-accent/15 text-accent"
                      : "border-rose-400/40 bg-rose-400/15 text-rose-300"
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {optPlan.constraints_satisfied?.all_satisfied ? "All Constraints Satisfied" : "Infeasible Constraints"}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                <div className="rounded-lg border border-line bg-surfaceAlt p-2.5">
                  <div className="text-inkDim">Cost / Budget</div>
                  <div className="mt-0.5 font-semibold text-ink">
                    {optPlan.total_cost ?? 0} / {optPlan.budget_limit ?? budgetInput}
                  </div>
                </div>
                <div className="rounded-lg border border-line bg-surfaceAlt p-2.5">
                  <div className="text-inkDim">NORTH Sites</div>
                  <div className="mt-0.5 font-semibold text-sky-300">{optPlan.regional_counts?.NORTH ?? 0}</div>
                </div>
                <div className="rounded-lg border border-line bg-surfaceAlt p-2.5">
                  <div className="text-inkDim">CENTRAL Sites</div>
                  <div className="mt-0.5 font-semibold text-rose-300">{optPlan.regional_counts?.CENTRAL ?? 0}</div>
                </div>
                <div className="rounded-lg border border-line bg-surfaceAlt p-2.5">
                  <div className="text-inkDim">SOUTH Sites</div>
                  <div className="mt-0.5 font-semibold text-amber-300">{optPlan.regional_counts?.SOUTH ?? 0}</div>
                </div>
                <div className="rounded-lg border border-line bg-surfaceAlt p-2.5">
                  <div className="text-inkDim">Total Priority</div>
                  <div className="mt-0.5 font-semibold text-accent">{optPlan.total_priority_captured ?? 0}</div>
                </div>
              </div>

              {(optPlan.selected_sites || []).length > 0 ? (
                <div className="overflow-x-auto max-h-64 rounded-lg border border-line">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-surfaceAlt text-inkMuted border-b border-line">
                      <tr>
                        <th className="px-3 py-2">Rank</th>
                        <th className="px-3 py-2">Site ID</th>
                        <th className="px-3 py-2">Region</th>
                        <th className="px-3 py-2">Cost</th>
                        <th className="px-3 py-2">Score</th>
                        <th className="px-3 py-2">Selection Rationale</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {optPlan.selected_sites.map((s) => (
                        <tr key={s.site_id} className="hover:bg-surfaceHover/40">
                          <td className="px-3 py-2 text-accent font-semibold">#{s.priority_rank}</td>
                          <td className="px-3 py-2 font-medium text-ink">
                            <button
                              type="button"
                              onClick={() => inspectSite(s.site_id)}
                              className="underline decoration-accent/50 underline-offset-2 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
                            >
                              {s.site_id}
                            </button>
                          </td>
                          <td className="px-3 py-2 text-inkMuted">{s.region}</td>
                          <td className="px-3 py-2 text-ink">{s.audit_cost}</td>
                          <td className="px-3 py-2 font-semibold text-accent">{formatScore(s.site_priority_score)}</td>
                          <td className="px-3 py-2 text-inkMuted">{s.selection_rationale}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState title="No sites selected under current constraint budget" description={optPlan.message} />
              )}
            </div>
          </div>
        </section>
      )}

      {/* SECTION G: MODEL VALIDATION & DATA QUALITY */}
      {showSection("validation") && (
        <section id="ghost-validation" className="space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="text-base font-semibold text-ink">
              G. Model Validation (CAL GroupKFold) &amp; Data-Quality Report
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-ink">Held-Out CAL Calibration Curve (10 Bins)</h3>
                <span className="text-[11px] text-accent">
                  OOF AUC {occVal.hmm_oof_auc_roc} · Acc {pct(occVal.hmm_accuracy_at_0_5)} vs Naive{" "}
                  {pct(occVal.naive_detection_accuracy)}
                </span>
              </div>
              {calibrationChartData.length > 0 ? (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={calibrationChartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="#1C2922" strokeDasharray="3 3" />
                      <XAxis dataKey="bin" stroke="#9AAFA2" fontSize={10.5} />
                      <YAxis domain={[0, 1]} stroke="#9AAFA2" fontSize={11} tickFormatter={(v) => `${Math.round(v * 100)}%`} />
                      <Tooltip
                        contentStyle={{ backgroundColor: "#0D1511", borderColor: "#24382C", fontSize: "12px" }}
                        formatter={(v) => (typeof v === "number" ? pct(v) : v)}
                      />
                      <Legend wrapperStyle={{ fontSize: "11.5px" }} />
                      <ReferenceLine y={0.5} stroke="#24382C" />
                      <Line type="monotone" dataKey="empirical_occupancy_rate" name="Empirical CAL Rate" stroke="#52D160" strokeWidth={2.5} />
                      <Line type="monotone" dataKey="mean_predicted_psi" name="Mean Predicted ψ" stroke="#38BDF8" strokeDasharray="4 4" strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState title="No calibration curve bins available" />
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1">
                {Object.entries(occVal.per_wave || {}).map(([w, m]) => (
                  <div key={w} className="rounded-lg border border-line bg-surfaceAlt p-2">
                    <div className="font-semibold text-ink">{w} CAL</div>
                    <div className="text-[11px] text-accent">AUC {m.auc_roc}</div>
                    <div className="text-[10.5px] text-inkDim">Brier {m.brier_score}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-ink flex items-center gap-1.5">
                  <Database className="h-4 w-4 text-accent" aria-hidden="true" />
                  In-Memory Cleaning &amp; Integrity Audit
                </h3>
                <span className="text-[11px] text-inkDim">
                  TP AUC {detVal.oof_auc_roc} · FP AUC {detVal.fp_validation?.oof_auc_roc ?? "—"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-lg border border-line bg-surfaceAlt p-2.5">
                  <div className="text-inkDim">Duplicate Rows Stripped</div>
                  <div className="mt-0.5 font-semibold text-ink">
                    Habitat: {dataQuality.cleaning_summary?.duplicates_removed?.habitat_by_wave ?? 0} · Surveys:{" "}
                    {dataQuality.cleaning_summary?.duplicates_removed?.surveys ?? 0} · Det:{" "}
                    {dataQuality.cleaning_summary?.duplicates_removed?.detector_outputs ?? 0}
                  </div>
                </div>
                <div className="rounded-lg border border-line bg-surfaceAlt p-2.5">
                  <div className="text-inkDim">Normalized Fields</div>
                  <div className="mt-0.5 font-semibold text-ink">
                    Waves: {dataQuality.cleaning_summary?.normalized_fields?.waves_normalized ?? 0} · % Strings:{" "}
                    {dataQuality.cleaning_summary?.normalized_fields?.percent_scores_converted ?? 0}
                  </div>
                </div>
                <div className="rounded-lg border border-line bg-surfaceAlt p-2.5">
                  <div className="text-inkDim">Zero/Missing Active Effort</div>
                  <div className="mt-0.5 font-semibold text-amber-300">
                    {dataQuality.totals?.inactive_or_invalid_surveys ?? 0} surveys (
                    {dataQuality.totals?.masked_inactive_or_missing_observations ?? 0} rows) flagged non-informative
                  </div>
                </div>
                <div className="rounded-lg border border-line bg-surfaceAlt p-2.5">
                  <div className="text-inkDim">Integrity Guardrails</div>
                  <div className="mt-0.5 font-semibold text-accent">
                    {dataQuality.valid
                      ? `Verified: ${dataQuality.totals?.cal_sites ?? 0} CAL / ${dataQuality.totals?.blind_sites ?? 0} BLIND split isolated`
                      : "Check warnings"}
                  </div>
                </div>
              </div>

              <div className="h-32 w-full pt-1">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={valBarData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke="#1C2922" strokeDasharray="3 3" />
                    <XAxis dataKey="metric" stroke="#9AAFA2" fontSize={10.5} />
                    <YAxis domain={[0, 1]} stroke="#9AAFA2" fontSize={10.5} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#0D1511", borderColor: "#24382C", fontSize: "12px" }}
                      formatter={(val, _name, item) =>
                        item?.payload?.isPct ? pct(val) : Number(val).toFixed(3)
                      }
                    />
                    <Bar dataKey="score" radius={[4, 4, 0, 0]}>
                      {valBarData.map((_, idx) => (
                        <Cell key={idx} fill={idx === 0 || idx === 2 ? "#52D160" : idx === 3 ? "#FBBF24" : "#38BDF8"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
