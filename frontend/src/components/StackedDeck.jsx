import {
  Fragment,
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import { MotionConfig, motion, useReducedMotion, useScroll, useTransform } from "framer-motion";

export const CARD_SHADES = [
  "bg-[#0a100e]",
  "bg-[#0e1513]",
  "bg-[#121b18]",
  "bg-[#16211e]",
  "bg-[#1a2723]",
  "bg-[#1f2e29]"
];

const StackedCardContext = createContext({ isCovered: false, index: 0 });

export function useStackedCardCovered() {
  return useContext(StackedCardContext).isCovered;
}

function useMediaMatches(query) {
  const [matches, setMatches] = useState(() => {
    if (typeof window === "undefined" || !window.matchMedia) return true;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const mql = window.matchMedia(query);
    const onChange = (e) => setMatches(e.matches);
    setMatches(mql.matches);
    if (mql.addEventListener) {
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    }
    mql.addListener(onChange);
    return () => mql.removeListener(onChange);
  }, [query]);

  return matches;
}

const DeckCard = memo(function DeckCard({
  card,
  index,
  total,
  shade,
  topbarHeight,
  isDeckActive,
  isCovered,
  deckProgress,
  anchorRefCallback,
  stickyRefCallback,
  bodyRefCallback
}) {
  const prefersReduced = useReducedMotion();
  const isLast = index === total - 1;
  const offsetPx = Math.min(index, 2) * 16;
  const stickyTopPx = topbarHeight + offsetPx;

  const startAt = total > 1 ? index / (total - 1) : 0;
  const endScale = 1 - (total - 1 - index) * 0.025;
  const scaled = useTransform(deckProgress, [startAt, 1], [1, endScale]);
  const scaleValue = prefersReduced || !isDeckActive || isLast ? 1 : scaled;

  const cardHeightExpr = `calc(100dvh - ${topbarHeight}px - 1rem - ${offsetPx}px)`;
  const hideInside = isDeckActive && isCovered;

  const contextValue = useMemo(
    () => ({ isCovered: hideInside, index }),
    [hideInside, index]
  );

  // Actively pause all HTML5 <video> elements inside a covered card shell
  const cardElRef = useRef(null);
  useEffect(() => {
    if (!hideInside || !cardElRef.current) return;
    cardElRef.current.querySelectorAll("video").forEach((vid) => {
      try {
        if (!vid.paused) vid.pause();
      } catch {
        // ignore media pause error
      }
    });
  }, [hideInside]);

  return (
    <Fragment>
      {/* 1) Zero-height anchor with scroll-margin-top equal to exact sticky offset */}
      <div
        ref={anchorRefCallback}
        id={card.id}
        data-stack-anchor={index}
        data-stack-path={card.path}
        aria-hidden="true"
        className="h-0 w-full pointer-events-none"
        style={{ scrollMarginTop: `${stickyTopPx}px` }}
      />

      {/* 2) Direct non-transformed sticky wrapper */}
      <div
        ref={stickyRefCallback}
        data-stack-card={index}
        className={isDeckActive ? "sticky px-3 sm:px-5 lg:px-6" : "static px-3 sm:px-5 lg:px-6 mb-4"}
        style={
          isDeckActive
            ? {
                top: `calc(${topbarHeight}px + ${offsetPx}px)`,
                zIndex: index + 1
              }
            : undefined
        }
      >
        <StackedCardContext.Provider value={contextValue}>
          <MotionConfig reducedMotion={hideInside ? "always" : "user"}>
            <motion.div
              ref={cardElRef}
              aria-label={card.title}
              style={{
                scale: scaleValue,
                ...(isDeckActive ? { height: cardHeightExpr } : {})
              }}
              className={`${shade} w-full origin-top rounded-3xl border border-white/10 shadow-[0_-16px_48px_rgba(0,0,0,0.55)] flex flex-col overflow-hidden will-change-transform`}
            >
              <div
                className="shrink-0 px-6 py-3 border-b border-white/10 flex items-center justify-between gap-3"
                style={hideInside ? { visibility: "hidden", pointerEvents: "none" } : undefined}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono text-[11px] font-semibold text-accent">
                    0{index + 1}
                  </span>
                  <h2 className="text-sm font-semibold tracking-tight text-ink truncate">
                    {card.title}
                  </h2>
                  {card.subtitle && (
                    <span className="hidden md:inline text-xs text-inkMuted truncate">
                      — {card.subtitle}
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-inkDim shrink-0">{card.path}</span>
              </div>

              <div
                ref={bodyRefCallback}
                className={`flex-1 min-h-0 px-6 py-4 ${isDeckActive ? "overflow-y-auto" : "overflow-visible"}`}
                style={hideInside ? { visibility: "hidden", pointerEvents: "none" } : undefined}
              >
                {card.content}
              </div>
            </motion.div>
          </MotionConfig>
        </StackedCardContext.Provider>
      </div>

      {/* 3) 10vh scroll spacer between cards (omitted after card 6) */}
      {!isLast && (
        <div
          aria-hidden="true"
          className={isDeckActive ? "h-[10vh] w-full pointer-events-none" : "hidden"}
        />
      )}
    </Fragment>
  );
});

export function StackedDeck({ cards, activePathname, activeHash }) {
  const deckRef = useRef(null);
  const anchorRefs = useRef([]);
  const stickyRefs = useRef([]);
  const bodyRefs = useRef([]);
  const activeIdxRef = useRef(0);

  const prefersReduced = useReducedMotion();
  const isDeckActive = useMediaMatches("(min-width: 1024px) and (min-height: 600px)");

  const [topbarHeight, setTopbarHeight] = useState(64);
  const [coveredMap, setCoveredMap] = useState(() => cards.map(() => false));

  // Measure real TopBar element height live via ResizeObserver
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const header = document.querySelector('[data-app-topbar="true"]');
    if (!header) return undefined;

    const measure = () => {
      const h = Math.round(header.getBoundingClientRect().height);
      if (h > 0) setTopbarHeight(h);
    };
    measure();

    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(header);
    return () => ro.disconnect();
  }, []);

  // Track window scroll progress over the full deck container
  const { scrollYProgress } = useScroll({
    target: deckRef,
    offset: ["start start", "end end"]
  });

  const emitActiveIndex = useCallback(
    (idx) => {
      if (activeIdxRef.current === idx) return;
      activeIdxRef.current = idx;
      const item = cards[idx];
      window.dispatchEvent(
        new CustomEvent("canopy:active-stack-index", {
          detail: { index: idx, path: item?.path }
        })
      );
    },
    [cards]
  );

  // Single rAF-throttled scroll check computing both covered cards & active sidebar highlight
  useEffect(() => {
    let rafId = null;

    const evaluate = () => {
      rafId = null;
      const nextCovered = cards.map((_, i) => {
        if (!isDeckActive || i >= cards.length - 1) return false;
        const nextSticky = stickyRefs.current[i + 1];
        if (!nextSticky) return false;
        const nextStickyTop = topbarHeight + Math.min(i + 1, 2) * 16;
        return nextSticky.getBoundingClientRect().top <= nextStickyTop + 1;
      });

      setCoveredMap((prev) => {
        if (prev.length === nextCovered.length && prev.every((v, idx) => v === nextCovered[idx])) {
          return prev;
        }
        return nextCovered;
      });

      // Active item = last anchor above viewport midpoint (fallback 0)
      if (window.scrollY <= 12) {
        emitActiveIndex(0);
        return;
      }
      const midY = window.innerHeight * 0.5;
      let activeIdx = 0;
      for (let i = 0; i < cards.length; i++) {
        const anchor = anchorRefs.current[i];
        if (!anchor) continue;
        if (anchor.getBoundingClientRect().top <= midY) {
          activeIdx = i;
        }
      }
      emitActiveIndex(activeIdx);
    };

    const onScrollOrResize = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(evaluate);
    };

    evaluate();
    window.addEventListener("scroll", onScrollOrResize, { passive: true });
    window.addEventListener("resize", onScrollOrResize, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScrollOrResize);
      window.removeEventListener("resize", onScrollOrResize);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [cards, isDeckActive, topbarHeight, emitActiveIndex]);

  const scrollToCardIndex = useCallback(
    (idx, hash = "") => {
      const anchor = anchorRefs.current[idx];
      if (!anchor) return;
      const offsetPx = Math.min(idx, 2) * 16;
      const stickyTopPx = topbarHeight + offsetPx;
      const immediate = Boolean(prefersReduced);

      emitActiveIndex(idx);

      if (window.lenis && typeof window.lenis.scrollTo === "function") {
        window.lenis.scrollTo(anchor, {
          offset: isDeckActive ? -stickyTopPx : -topbarHeight,
          immediate
        });
      } else {
        anchor.scrollIntoView({
          behavior: immediate ? "auto" : "smooth",
          block: "start"
        });
      }

      // If an inner element hash was also requested (#live-map, #fusion, #chart), scroll inner card body cleanly
      if (hash) {
        const cleanId = hash === "#chart" ? "cluster-chart-section" : hash.replace(/^#/, "");
        window.setTimeout(() => {
          const innerEl = document.getElementById(cleanId);
          if (innerEl && cleanId !== cards[idx]?.id) {
            innerEl.scrollIntoView({ behavior: immediate ? "auto" : "smooth", block: "start" });
          }
        }, immediate ? 0 : 180);
      }
    },
    [topbarHeight, prefersReduced, isDeckActive, emitActiveIndex, cards]
  );

  // Sync scroll position when pathname changes across the 6 stacked routes
  useEffect(() => {
    const idx = cards.findIndex((c) => c.path === activePathname);
    if (idx < 0) return undefined;
    const t = window.setTimeout(() => {
      scrollToCardIndex(idx, activeHash || "");
    }, 30);
    return () => window.clearTimeout(t);
  }, [activePathname, activeHash, cards, scrollToCardIndex]);

  // Listen to clicks on already-active Sidebar nav items
  useEffect(() => {
    const onJump = (e) => {
      const targetPath = e.detail?.path;
      const idx = cards.findIndex((c) => c.path === targetPath);
      if (idx >= 0) {
        scrollToCardIndex(idx, e.detail?.hash || "");
      }
    };
    window.addEventListener("canopy:scroll-to-panel", onJump);
    return () => window.removeEventListener("canopy:scroll-to-panel", onJump);
  }, [cards, scrollToCardIndex]);

  const setAnchorRef = useCallback(
    (idx) => (el) => {
      anchorRefs.current[idx] = el;
    },
    []
  );
  const setStickyRef = useCallback(
    (idx) => (el) => {
      stickyRefs.current[idx] = el;
    },
    []
  );
  const setBodyRef = useCallback(
    (idx) => (el) => {
      bodyRefs.current[idx] = el;
    },
    []
  );

  return (
    <div ref={deckRef} className="relative w-full pb-4">
      {cards.map((card, index) => (
        <DeckCard
          key={card.key}
          card={card}
          index={index}
          total={cards.length}
          shade={CARD_SHADES[index] || CARD_SHADES[CARD_SHADES.length - 1]}
          topbarHeight={topbarHeight}
          isDeckActive={isDeckActive}
          isCovered={Boolean(coveredMap[index])}
          deckProgress={scrollYProgress}
          anchorRefCallback={setAnchorRef(index)}
          stickyRefCallback={setStickyRef(index)}
          bodyRefCallback={setBodyRef(index)}
        />
      ))}
    </div>
  );
}
