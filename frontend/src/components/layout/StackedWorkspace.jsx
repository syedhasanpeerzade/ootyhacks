import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { animate, motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { useLocation } from "react-router-dom";
import Dashboard from "../../pages/Dashboard";
import Research from "../../pages/Research";
import DiscoveryEngine from "../../pages/DiscoveryEngine";
import EvidenceInspector from "../../pages/EvidenceInspector";
import CorridorTrends from "../../pages/CorridorTrends";
import ValidationLab from "../../pages/ValidationLab";
import FieldResearch from "../../pages/FieldResearch";
import GhostPopulation from "../../pages/GhostPopulation";
import Settings from "../../pages/Settings";
import InvestigationAlerts from "../../pages/InvestigationAlerts";
import Profile from "../../pages/Profile";

export const STACKED_ROUTES = [
  { key: "home", path: "/", label: "Home" },
  { key: "research", path: "/research", label: "Species & Records" },
  { key: "discoveryQueue", path: "/discovery-queue", label: "Discovery Queue" },
  { key: "evidenceInspector", path: "/evidence-inspector", label: "Evidence Inspector" },
  { key: "clusterExplorer", path: "/cluster-explorer", label: "Sound & Photo Clusters" },
  { key: "corridorTrends", path: "/corridor-trends", label: "Corridor & Trends" },
  { key: "validationLab", path: "/validation-lab", label: "Upload & Analyze" },
  { key: "fieldResearch", path: "/field-research", label: "Field Research" },
  { key: "ghostPopulation", path: "/ghost-population", label: "Ghost Population" },
  { key: "settings", path: "/settings", label: "Settings" },
  { key: "alerts", path: "/alerts", label: "Notifications" },
  { key: "profile", path: "/profile", label: "Profile" }
];

export const STACK_INDEX_BY_PATH = new Map(STACKED_ROUTES.map((item, idx) => [item.path, idx]));

// Static panel element instances created once so scroll/navigation updates never remount pages
const STATIC_PANEL_VIEWS = [
  <Dashboard key="panel-home" />,
  <Research key="panel-research" />,
  <DiscoveryEngine key="panel-queue" mode="queue" />,
  <EvidenceInspector key="panel-evidence" />,
  <DiscoveryEngine key="panel-cluster" mode="cluster" />,
  <CorridorTrends key="panel-trends" />,
  <ValidationLab key="panel-lab" />,
  <FieldResearch key="panel-field" />,
  <GhostPopulation key="panel-ghost" />,
  <Settings key="panel-settings" />,
  <InvestigationAlerts key="panel-alerts" />,
  <Profile key="panel-profile" />
];

const StackedCard = memo(function StackedCard({
  panel,
  index,
  total,
  anchorRefCallback,
  cardRefCallback,
  nextCardRef,
  children
}) {
  const shouldReduceMotion = useReducedMotion();
  const isLast = index === total - 1;
  const stickyTopPx = 72 + Math.min(index * 4, 24);
  const nextStickyTop = 72 + Math.min((index + 1) * 4, 24);

  // Scroll-linked 2D GPU transforms triggered strictly when the next panel rises over this panel
  const { scrollYProgress } = useScroll({
    target: nextCardRef,
    offset: ["start 96%", `start ${nextStickyTop}px`]
  });

  const targetScale = 0.93 + Math.min(index, 6) * 0.007;
  const scale = useTransform(scrollYProgress, [0, 1], isLast ? [1, 1] : [1, targetScale]);
  const opacity = useTransform(scrollYProgress, [0, 0.85, 1], isLast ? [1, 1, 1] : [1, 0.76, 0.48]);
  const y = useTransform(scrollYProgress, [0, 1], isLast ? [0, 0] : [0, -10]);

  const isHome = panel.path === "/";
  const bodyClass = isHome
    ? "flex-1 lg:overflow-y-auto overscroll-y-auto"
    : "flex-1 lg:overflow-y-auto overscroll-y-auto px-4 py-6 lg:px-7";

  const motionStyle =
    shouldReduceMotion || isLast
      ? { contain: "layout style paint" }
      : {
          scale,
          opacity,
          y,
          transformOrigin: "top center",
          willChange: "transform, opacity",
          contain: "layout style paint"
        };

  return (
    <>
      {index > 0 && <div aria-hidden="true" className="h-6 lg:h-[12vh] w-full pointer-events-none" />}

      {/* Non-sticky flow anchor marks this panel's exact document scroll position */}
      <div
        ref={anchorRefCallback}
        data-stack-anchor={index}
        data-stack-path={panel.path}
        aria-hidden="true"
        className="h-px w-full pointer-events-none"
      />

      {/* Sticky application-screen frame sharing the workspace containing block */}
      <div
        ref={cardRefCallback}
        data-stack-card={index}
        className="lg:sticky px-3 sm:px-5 lg:px-6"
        style={{
          top: `${stickyTopPx}px`,
          zIndex: 10 + index
        }}
      >
        <motion.article
          aria-label={panel.label}
          style={motionStyle}
          className="w-full rounded-2xl border border-[#243B2D] bg-[#090D0B] shadow-[0_6px_18px_rgba(0,0,0,0.55)] overflow-hidden flex flex-col lg:h-[calc(100vh-158px)]"
        >
          <div className={bodyClass}>
            <div className={isHome ? "" : "max-w-[1400px] mx-auto"}>{children}</div>
          </div>
        </motion.article>
      </div>
    </>
  );
});

export function StackedWorkspace() {
  const location = useLocation();
  const shouldReduceMotion = useReducedMotion();

  const anchorRefs = useRef([]);
  const ref0 = useRef(null);
  const ref1 = useRef(null);
  const ref2 = useRef(null);
  const ref3 = useRef(null);
  const ref4 = useRef(null);
  const ref5 = useRef(null);
  const ref6 = useRef(null);
  const ref7 = useRef(null);
  const ref8 = useRef(null);
  const ref9 = useRef(null);
  const ref10 = useRef(null);
  const ref11 = useRef(null);
  const tailSentinelRef = useRef(null);

  const cardTargetRefs = useMemo(
    () => [ref0, ref1, ref2, ref3, ref4, ref5, ref6, ref7, ref8, ref9, ref10, ref11, tailSentinelRef],
    []
  );

  const initialIdx = STACK_INDEX_BY_PATH.get(location.pathname) ?? 0;
  const activeIndexRef = useRef(initialIdx);
  const jumpAnimRef = useRef(null);
  const isJumpingRef = useRef(false);

  const emitActiveIndex = useCallback((idx) => {
    if (activeIndexRef.current === idx) return;
    activeIndexRef.current = idx;
    const item = STACKED_ROUTES[idx];
    window.dispatchEvent(new CustomEvent("canopy:active-stack-index", { detail: { index: idx, path: item?.path } }));
  }, []);

  const setAnchorRef = useCallback(
    (idx) => (node) => {
      anchorRefs.current[idx] = node;
    },
    []
  );

  const setCardRef = useCallback(
    (idx) => (node) => {
      if (cardTargetRefs[idx]) {
        cardTargetRefs[idx].current = node;
      }
    },
    [cardTargetRefs]
  );

  const scrollToPanel = useCallback(
    (idx) => {
      const anchor = anchorRefs.current[idx];
      if (!anchor) return;
      const stickyTopPx = 72 + Math.min(idx * 4, 24);
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const rawTop =
        idx === 0
          ? 0
          : Math.max(0, Math.round(anchor.getBoundingClientRect().top + window.scrollY - stickyTopPx));
      const top = Math.min(maxScroll, rawTop);

      jumpAnimRef.current?.stop();
      emitActiveIndex(idx);

      if (shouldReduceMotion || Math.abs(top - window.scrollY) < 4) {
        isJumpingRef.current = false;
        window.scrollTo({ top, left: 0, behavior: "instant" });
        return;
      }

      isJumpingRef.current = true;
      jumpAnimRef.current = animate(window.scrollY, top, {
        duration: 0.42,
        ease: [0.22, 1, 0.36, 1],
        onUpdate: (latest) => {
          window.scrollTo({ top: latest, left: 0, behavior: "instant" });
        },
        onComplete: () => {
          isJumpingRef.current = false;
        },
        onStop: () => {
          isJumpingRef.current = false;
        }
      });
    },
    [shouldReduceMotion, emitActiveIndex]
  );

  useEffect(() => {
    const cancelJump = () => {
      isJumpingRef.current = false;
      jumpAnimRef.current?.stop();
    };
    window.addEventListener("wheel", cancelJump, { passive: true });
    window.addEventListener("touchstart", cancelJump, { passive: true });
    return () => {
      jumpAnimRef.current?.stop();
      window.removeEventListener("wheel", cancelJump);
      window.removeEventListener("touchstart", cancelJump);
    };
  }, []);

  // Scroll only when pathname changes (prevents jumps on tab/search query updates)
  useEffect(() => {
    const targetIdx = STACK_INDEX_BY_PATH.get(location.pathname);
    if (typeof targetIdx !== "number") return;

    const timer = window.setTimeout(() => {
      scrollToPanel(targetIdx);
    }, 30);
    return () => window.clearTimeout(timer);
  }, [location.pathname, scrollToPanel]);

  // Allow clicking the currently active Sidebar item to scroll back to that panel
  useEffect(() => {
    const onJump = (e) => {
      const targetPath = e.detail?.path;
      const idx = STACK_INDEX_BY_PATH.get(targetPath);
      if (typeof idx === "number") {
        scrollToPanel(idx);
      }
    };
    window.addEventListener("canopy:scroll-to-panel", onJump);
    return () => window.removeEventListener("canopy:scroll-to-panel", onJump);
  }, [scrollToPanel]);

  // Sync active indicator & Sidebar highlight without re-rendering StackedWorkspace or panels
  useEffect(() => {
    let raf = null;
    const syncActiveByPosition = () => {
      raf = null;
      if (isJumpingRef.current) return;

      if (window.scrollY <= 36) {
        emitActiveIndex(0);
        return;
      }

      let best = 0;
      const triggerLine = window.innerHeight * 0.42;
      for (let i = 0; i < STACKED_ROUTES.length; i++) {
        const anchor = anchorRefs.current[i];
        if (!anchor) continue;
        if (anchor.getBoundingClientRect().top <= triggerLine) {
          best = i;
        }
      }
      emitActiveIndex(best);
    };

    const onScroll = () => {
      if (raf || isJumpingRef.current) return;
      raf = window.requestAnimationFrame(syncActiveByPosition);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [emitActiveIndex]);

  return (
    <div className="relative bg-[radial-gradient(ellipse_at_top,#0F1C14_0%,#070B08_58%,#050806_100%)] pt-2 pb-4">
      {STACKED_ROUTES.map((panel, index) => (
        <StackedCard
          key={panel.key}
          panel={panel}
          index={index}
          total={STACKED_ROUTES.length}
          anchorRefCallback={setAnchorRef(index)}
          cardRefCallback={setCardRef(index)}
          nextCardRef={cardTargetRefs[index + 1]}
        >
          {STATIC_PANEL_VIEWS[index]}
        </StackedCard>
      ))}

      <div ref={tailSentinelRef} aria-hidden="true" className="h-px w-full pointer-events-none" />
    </div>
  );
}
