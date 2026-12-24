import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { X } from "lucide-react";
import { fetchDashboardSummary, fetchHealth } from "../../services/dashboardService";
import { FEATURE_GUIDE } from "../../utils/featureGuide";
import { PageTransitionStage } from "./PageTransitionStage";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";

const GUIDE_STEPS = [
  {
    step: "01",
    title: "Upload & Analyze",
    to: "/validation-lab",
    desc: "Upload wildlife audio or camera-trap images in Validation Lab. Prototype adapters classify species and filter noise."
  },
  {
    step: "02",
    title: "Browse or Triage",
    to: "/discovery-queue",
    desc: "Use Research to search all records, or open Discovery Queue to focus strictly on unfamiliar wildlife candidates."
  },
  {
    step: "03",
    title: "Group Patterns",
    to: "/cluster-explorer",
    desc: "Run DBSCAN similarity clustering in Cluster Explorer to spot repeating unfamiliar detections."
  },
  {
    step: "04",
    title: "Inspect & Pair Proof",
    to: "/evidence-inspector",
    desc: "Review audio, spectrograms, priority factors, and pair matching audio + photo events in Evidence Inspector."
  }
];

const FEATURE_DIRECTORY_KEYS = [
  "research",
  "discoveryQueue",
  "evidenceInspector",
  "clusterExplorer",
  "corridorTrends",
  "validationLab",
  "fieldResearch"
];

export function AppShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [apiStatus, setApiStatus] = useState("checking");
  const [apiSummary, setApiSummary] = useState(null);
  const [openAlertCount, setOpenAlertCount] = useState(0);
  const [unknownCandidateCount, setUnknownCandidateCount] = useState(0);
  const [guideOpen, setGuideOpen] = useState(false);

  const openMobileMenu = useCallback(() => setMobileOpen(true), []);
  const closeMobileMenu = useCallback(() => setMobileOpen(false), []);
  const toggleGuide = useCallback(() => setGuideOpen((prev) => !prev), []);

  useEffect(() => {
    if (!guideOpen) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setGuideOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [guideOpen]);

  useEffect(() => {
    let active = true;
    const sync = async () => {
      try {
        const [health, summary] = await Promise.all([
          fetchHealth(),
          fetchDashboardSummary()
        ]);
        if (active) {
          setApiStatus(health?.status === "ok" ? "connected" : "error");
          setApiSummary(summary || null);
          setOpenAlertCount(summary?.open_alert_count || 0);
          setUnknownCandidateCount(summary?.unknown_candidate_count || 0);
        }
      } catch {
        if (active) setApiStatus("error");
      }
    };
    sync();
    const timer = setInterval(sync, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return (
    <div className="min-h-screen bg-canvas text-ink overflow-x-clip">
      <Sidebar
        openAlertCount={openAlertCount}
        unknownCandidateCount={unknownCandidateCount}
        mobileOpen={mobileOpen}
        onCloseMobile={closeMobileMenu}
      />

      <div className="lg:pl-[244px] min-h-screen flex flex-col">
        <div className="relative flex-1 flex flex-col">
          <TopBar
            apiStatus={apiStatus}
            apiSummary={apiSummary}
            onOpenMobileMenu={openMobileMenu}
            onOpenGuide={toggleGuide}
            overlay={false}
          />

          {guideOpen &&
            typeof document !== "undefined" &&
            createPortal(
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="canopy-guide-title"
                className="fixed inset-0 z-[999] flex items-center justify-center bg-black/75 p-4"
                onClick={() => setGuideOpen(false)}
              >
                <div
                  className="w-full max-w-3xl max-h-[85vh] overflow-y-auto rounded-xl border border-lineStrong bg-surface p-5 shadow-card space-y-4"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
                    <div>
                      <h2 id="canopy-guide-title" className="text-base font-semibold text-ink">
                        Canopy AI Platform Guide
                      </h2>
                      <p className="mt-1 text-xs text-inkMuted">
                        Understand how wildlife uploads flow into observations, discovery triage, similarity clusters, and evidence verification.
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label="Close guide"
                      onClick={() => setGuideOpen(false)}
                      className="rounded-lg border border-lineStrong p-1.5 text-inkMuted hover:text-ink"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div>
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-inkDim">
                      End-to-End Research Workflow
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {GUIDE_STEPS.map((item) => (
                        <Link
                          key={item.step}
                          to={item.to}
                          onClick={() => setGuideOpen(false)}
                          className="rounded-lg border border-line bg-surfaceAlt p-3 transition-colors hover:border-accent/50"
                        >
                          <div className="font-mono text-[10.5px] text-accent">STEP {item.step}</div>
                          <div className="mt-0.5 text-xs font-semibold text-ink">{item.title}</div>
                          <p className="mt-1 text-[11px] leading-relaxed text-inkMuted">{item.desc}</p>
                        </Link>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-inkDim">
                      Which Page Should I Use?
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {FEATURE_DIRECTORY_KEYS.map((key) => {
                        const item = FEATURE_GUIDE[key];
                        return (
                          <Link
                            key={key}
                            to={item.to}
                            onClick={() => setGuideOpen(false)}
                            className="rounded-lg border border-line bg-surfaceAlt px-3 py-2.5 transition-colors hover:border-accent/50"
                          >
                            <div className="flex items-center justify-between text-xs font-semibold text-ink">
                              <span>{item.title}</span>
                              <span className="text-[10.5px] font-normal text-accent">{item.shortRole}</span>
                            </div>
                            <p className="mt-1 text-[11px] text-inkMuted leading-relaxed">{item.whenToUse}</p>
                          </Link>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-lg border border-warn/40 bg-warn/10 px-3.5 py-2.5 text-[11px] text-[#E5C57B]">
                    <strong>Important distinction:</strong> Prototype adapter outputs are marked{" "}
                    <span className="font-mono">SIMULATED AI</span>, seeded examples are marked{" "}
                    <span className="font-mono">DEMO DATA</span>, and low-confidence biological detections are flagged as{" "}
                    <span className="font-mono">Unknown Candidate</span> for expert review—never as confirmed new species.
                  </div>
                </div>
              </div>,
              document.body
            )}

          <main className="flex-1 flex flex-col">
            <PageTransitionStage />
          </main>
        </div>

        <footer className="border-t border-line px-4 py-3.5 lg:px-7 text-[11px] text-inkMuted flex flex-wrap items-center justify-between gap-2">
          <span>Canopy AI Biodiversity Research Platform</span>
          <div className="flex items-center gap-4">
            <Link to="/terms" className="hover:text-inkMuted">Terms</Link>
            <Link to="/privacy" className="hover:text-inkMuted">Privacy</Link>
            <span>Automated outputs require expert verification</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
