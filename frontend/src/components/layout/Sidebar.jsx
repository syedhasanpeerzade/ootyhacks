import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  AudioLines,
  BarChart3,
  Bell,
  Camera,
  CheckCircle2,
  ChevronDown,
  Clock,
  Compass,
  FileSearch,
  FileText,
  FlaskConical,
  GitBranch,
  Home,
  Layers,
  LayoutGrid,
  Leaf,
  MapPin,
  Mic,
  Network,
  PawPrint,
  PlusCircle,
  ScanSearch,
  SearchCode,
  Settings,
  Shield,
  SlidersHorizontal,
  Star,
  Trees,
  TrendingUp,
  User
} from "lucide-react";
import { FEATURE_GUIDE } from "../../utils/featureGuide";

const PRIMARY_ITEMS = [
  {
    key: "home",
    label: "Home",
    to: "/",
    end: true,
    icon: Home,
    children: [
      { label: "Overview", to: "/", icon: LayoutGrid, match: (loc) => loc.pathname === "/" && loc.hash !== "#live-map" },
      { label: "Map & Live", to: "/#live-map", icon: MapPin, match: (loc) => loc.pathname === "/" && loc.hash === "#live-map" }
    ]
  },
  {
    key: "research",
    label: "Research",
    to: "/research",
    icon: SearchCode,
    children: [
      {
        label: "All Observations",
        to: "/research?tab=observations",
        icon: AudioLines,
        match: (loc) => {
          if (loc.pathname !== "/research") return false;
          const p = new URLSearchParams(loc.search);
          return p.get("tab") !== "species" && p.get("type") !== "audio";
        }
      },
      {
        label: "Species Catalog",
        to: "/research?tab=species",
        icon: PawPrint,
        match: (loc) => loc.pathname === "/research" && new URLSearchParams(loc.search).get("tab") === "species"
      },
      {
        label: "Audio Records",
        to: "/research?tab=observations&type=audio",
        icon: Mic,
        match: (loc) => loc.pathname === "/research" && new URLSearchParams(loc.search).get("type") === "audio"
      }
    ]
  },
  {
    key: "discoveryQueue",
    label: "Discovery Queue",
    to: "/discovery-queue",
    icon: ScanSearch,
    children: [
      {
        label: "Pending Candidates",
        to: "/discovery-queue",
        icon: Clock,
        match: (loc) => loc.pathname === "/discovery-queue" && new URLSearchParams(loc.search).get("sort") !== "priority"
      },
      {
        label: "Priority Queue",
        to: "/discovery-queue?sort=priority",
        icon: Star,
        match: (loc) => loc.pathname === "/discovery-queue" && new URLSearchParams(loc.search).get("sort") === "priority"
      }
    ]
  },
  {
    key: "evidenceInspector",
    label: "Evidence Inspector",
    to: "/evidence-inspector",
    icon: Compass,
    children: [
      {
        label: "Observation Proof",
        to: "/evidence-inspector",
        icon: FileSearch,
        match: (loc) => loc.pathname === "/evidence-inspector" && loc.hash !== "#fusion"
      },
      {
        label: "Audio + Photo Fusion",
        to: "/evidence-inspector#fusion",
        icon: Layers,
        match: (loc) => loc.pathname === "/evidence-inspector" && loc.hash === "#fusion"
      }
    ]
  },
  {
    key: "clusterExplorer",
    label: "Cluster Explorer",
    to: "/cluster-explorer",
    icon: Network,
    children: [
      {
        label: "Similarity Groups",
        to: "/cluster-explorer",
        icon: Network,
        match: (loc) => loc.pathname === "/cluster-explorer" && loc.hash !== "#chart"
      },
      {
        label: "Similarity Chart",
        to: "/cluster-explorer#chart",
        icon: BarChart3,
        match: (loc) => loc.pathname === "/cluster-explorer" && loc.hash === "#chart"
      }
    ]
  },
  {
    key: "corridorTrends",
    label: "Corridor & Trends",
    to: "/corridor-trends",
    icon: GitBranch,
    children: [
      {
        label: "Observation Trends",
        to: "/corridor-trends#activity-trends",
        icon: TrendingUp,
        match: (loc) => loc.pathname === "/corridor-trends" && loc.hash !== "#research-zones"
      },
      {
        label: "Habitat Zones",
        to: "/corridor-trends#research-zones",
        icon: Trees,
        match: (loc) => loc.pathname === "/corridor-trends" && loc.hash === "#research-zones"
      }
    ]
  },
  {
    key: "validationLab",
    label: "Validation Lab",
    to: "/validation-lab",
    icon: FlaskConical,
    children: [
      {
        label: "Audio Intelligence",
        to: "/validation-lab?mode=audio",
        icon: Mic,
        match: (loc) => loc.pathname === "/validation-lab" && new URLSearchParams(loc.search).get("mode") !== "visual"
      },
      {
        label: "Visual Intelligence",
        to: "/validation-lab?mode=visual",
        icon: Camera,
        match: (loc) => loc.pathname === "/validation-lab" && new URLSearchParams(loc.search).get("mode") === "visual"
      }
    ]
  },
  {
    key: "fieldResearch",
    label: "Field Research",
    to: "/field-research",
    icon: MapPin,
    children: [
      {
        label: "Log Survey Zone",
        to: "/field-research#register-zone",
        icon: PlusCircle,
        match: (loc) => loc.pathname === "/field-research" && loc.hash !== "#field-locations"
      },
      {
        label: "Active Sites Map",
        to: "/field-research#field-locations",
        icon: MapPin,
        match: (loc) => loc.pathname === "/field-research" && loc.hash === "#field-locations"
      }
    ]
  }
];

const SECONDARY_ITEMS = [
  {
    key: "settings",
    label: "Settings",
    to: "/settings",
    icon: Settings,
    children: [
      { label: "API & Security", to: "/settings", icon: SlidersHorizontal, match: (loc) => loc.pathname === "/settings" },
      { label: "Terms of Use", to: "/terms", icon: FileText, match: (loc) => loc.pathname === "/terms" }
    ]
  },
  {
    key: "alerts",
    label: "Notifications",
    to: "/alerts",
    icon: Bell,
    children: [
      {
        label: "Open Alerts",
        to: "/alerts?acknowledged=false",
        icon: Bell,
        match: (loc) => loc.pathname === "/alerts" && new URLSearchParams(loc.search).get("acknowledged") !== "true"
      },
      {
        label: "All Alerts",
        to: "/alerts?acknowledged=true",
        icon: CheckCircle2,
        match: (loc) => loc.pathname === "/alerts" && new URLSearchParams(loc.search).get("acknowledged") === "true"
      }
    ]
  },
  {
    key: "profile",
    label: "Profile",
    to: "/profile",
    icon: User,
    children: [
      { label: "Session Overview", to: "/profile", icon: User, match: (loc) => loc.pathname === "/profile" },
      { label: "Privacy Policy", to: "/privacy", icon: Shield, match: (loc) => loc.pathname === "/privacy" }
    ]
  }
];

function getActiveSectionKey(pathname) {
  if (pathname === "/") return "home";
  if (pathname.startsWith("/research")) return "research";
  if (pathname.startsWith("/discovery-queue")) return "discoveryQueue";
  if (pathname.startsWith("/evidence-inspector")) return "evidenceInspector";
  if (pathname.startsWith("/cluster-explorer")) return "clusterExplorer";
  if (pathname.startsWith("/corridor-trends")) return "corridorTrends";
  if (pathname.startsWith("/validation-lab")) return "validationLab";
  if (pathname.startsWith("/field-research")) return "fieldResearch";
  if (pathname.startsWith("/settings") || pathname.startsWith("/terms")) return "settings";
  if (pathname.startsWith("/alerts")) return "alerts";
  if (pathname.startsWith("/profile") || pathname.startsWith("/privacy")) return "profile";
  return null;
}

export function Sidebar({ openAlertCount = 0, mobileOpen, onCloseMobile }) {
  const location = useLocation();
  const shouldReduceMotion = useReducedMotion();
  const activeRouteKey = getActiveSectionKey(location.pathname);

  const [hoveredKey, setHoveredKey] = useState(null);
  const [pinnedKey, setPinnedKey] = useState(null);
  const leaveTimerRef = useRef(null);

  const expandedKey = hoveredKey ?? pinnedKey ?? activeRouteKey;

  useEffect(() => {
    setPinnedKey(null);
  }, [location.pathname, location.search, location.hash]);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onCloseMobile();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  useEffect(() => {
    return () => {
      if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
    };
  }, []);

  const handleGroupEnter = (key) => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    setHoveredKey(key);
  };

  const handleNavLeave = () => {
    if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
    leaveTimerRef.current = setTimeout(() => {
      setHoveredKey(null);
    }, 90);
  };

  const handleSubmenuNavigate = (targetUrl) => {
    const [targetPath, targetHash] = targetUrl.split("#");
    const cleanPath = targetPath.split("?")[0] || "/";
    if (location.pathname === cleanPath) {
      if (!targetHash) {
        window.scrollTo({ top: 0, behavior: shouldReduceMotion ? "auto" : "smooth" });
      } else {
        const elId = targetHash === "chart" ? "cluster-chart-section" : targetHash;
        const el = document.getElementById(elId);
        if (el) {
          el.scrollIntoView({ behavior: shouldReduceMotion ? "auto" : "smooth", block: "start" });
        }
      }
    }
    onCloseMobile();
  };

  const accordionTransition = shouldReduceMotion
    ? { duration: 0.01 }
    : { duration: 0.24, ease: [0.22, 1, 0.36, 1] };

  const renderNavSection = (item) => {
    const guideInfo = FEATURE_GUIDE[item.key];
    const tooltip = guideInfo ? `${item.label}: ${guideInfo.whatItDoes}` : item.label;
    const isRouteActive = activeRouteKey === item.key;
    const isOpen = expandedKey === item.key;
    const Icon = item.icon;

    return (
      <div
        key={item.key}
        onMouseEnter={() => handleGroupEnter(item.key)}
        className={`relative rounded-xl border transition-colors duration-200 ${
          isOpen || isRouteActive
            ? "border-lineStrong/80 bg-[#121B16]"
            : "border-transparent hover:bg-surfaceHover/50"
        }`}
      >
        {isRouteActive && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r bg-accent shadow-[0_0_8px_rgba(82,209,96,0.55)]"
          />
        )}

        <div className="flex items-center justify-between gap-1">
          <NavLink
            to={item.to}
            end={item.end}
            title={tooltip}
            onClick={() => {
              if (location.pathname === item.to) {
                window.scrollTo({ top: 0, behavior: shouldReduceMotion ? "auto" : "smooth" });
              }
              setPinnedKey(item.key);
              onCloseMobile();
            }}
            className="flex flex-1 items-center gap-2.5 px-3 py-2.5 text-[13px] font-medium min-w-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Icon
              className={`h-4 w-4 shrink-0 transition-colors ${
                isRouteActive || isOpen ? "text-accent" : "text-inkDim"
              }`}
            />
            <span
              className={`truncate leading-tight ${
                isRouteActive || isOpen ? "text-ink" : "text-inkMuted"
              }`}
            >
              {item.label}
            </span>
          </NavLink>

          <div className="flex items-center gap-1 pr-2 shrink-0">
            {item.key === "alerts" && openAlertCount > 0 && (
              <span
                aria-label={`${openAlertCount} open alerts`}
                className="inline-flex h-4 min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-canvas"
              >
                {openAlertCount}
              </span>
            )}
            <button
              type="button"
              aria-label={`Toggle ${item.label} submenu`}
              aria-expanded={isOpen}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setHoveredKey(null);
                setPinnedKey(isOpen ? "__none__" : item.key);
              }}
              className="rounded-md p-1 text-inkDim hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors"
            >
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-200 ${
                  isOpen ? "rotate-180 text-accent" : "text-accent/70"
                }`}
              />
            </button>
          </div>
        </div>

        <AnimatePresence initial={false}>
          {isOpen && (
            <motion.div
              key={`${item.key}-submenu`}
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={accordionTransition}
              className="overflow-hidden"
            >
              <div className="px-2 pb-2 pt-0.5 space-y-0.5">
                {item.children.map((sub, idx) => {
                  const SubIcon = sub.icon;
                  const isSubActive = sub.match ? sub.match(location) : false;
                  return (
                    <motion.div
                      key={sub.label}
                      initial={shouldReduceMotion ? false : { opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={shouldReduceMotion ? undefined : { opacity: 0, y: -3 }}
                      transition={
                        shouldReduceMotion
                          ? { duration: 0.01 }
                          : { duration: 0.18, delay: idx * 0.025, ease: [0.22, 1, 0.36, 1] }
                      }
                    >
                      <Link
                        to={sub.to}
                        onClick={() => handleSubmenuNavigate(sub.to)}
                        className={`flex items-center gap-2.5 rounded-lg pl-6 pr-2.5 py-1.5 text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                          isSubActive
                            ? "bg-accentMuted/75 text-accent font-medium"
                            : "text-inkMuted hover:bg-surfaceHover/70 hover:text-ink"
                        }`}
                      >
                        <SubIcon
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isSubActive ? "text-accent" : "text-inkDim"
                          }`}
                        />
                        <span className="truncate">{sub.label}</span>
                      </Link>
                    </motion.div>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={onCloseMobile}
          className="fixed inset-0 z-30 bg-black/65 lg:hidden"
        />
      )}

      <aside
        aria-label="Sidebar"
        onMouseLeave={handleNavLeave}
        className={`fixed inset-y-0 left-0 z-40 flex w-[232px] flex-col border-r border-line bg-sidebar transition-transform duration-200 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        {/* Brand */}
        <Link
          to="/"
          onClick={onCloseMobile}
          className="flex h-16 items-center gap-2.5 px-5 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accentMuted text-accent">
            <Leaf className="h-5 w-5" />
          </span>
          <span className="text-[15px] font-semibold tracking-tight text-ink">
            Canopy <span className="text-accent">ai</span>
          </span>
        </Link>

        {/* Expandable Primary + Secondary Navigation */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-1.5 space-y-1" aria-label="Primary navigation">
          {PRIMARY_ITEMS.map(renderNavSection)}

          <div className="my-2 border-t border-line pt-2 space-y-1">
            {SECONDARY_ITEMS.map(renderNavSection)}
          </div>
        </nav>

        {/* Explore the Unknown atmospheric card */}
        <div className="p-3 pt-1">
          <Link
            to="/discovery-queue"
            onClick={onCloseMobile}
            title="Jump to unidentified biological candidates awaiting expert verification"
            className="group relative block h-20 overflow-hidden rounded-xl border border-line bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <img
              src="/images/forest-card.jpg"
              alt="Misty forest canopy"
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover opacity-70 transition-transform duration-300 group-hover:scale-105"
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
            <div className="absolute inset-x-3 bottom-2 flex items-end justify-between">
              <div className="text-[12px] font-semibold leading-tight text-ink">
                Explore the Unknown
              </div>
              <ArrowRight className="h-4 w-4 text-ink transition-transform group-hover:translate-x-0.5" />
            </div>
          </Link>
        </div>
      </aside>
    </>
  );
}
