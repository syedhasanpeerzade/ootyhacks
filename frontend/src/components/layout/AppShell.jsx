import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useReducedMotion } from "framer-motion";
import { fetchDashboardSummary, fetchHealth } from "../../services/dashboardService";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";

function hasScrollableAncestor(node) {
  let el = node;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.classList?.contains("leaflet-container")) return true;
    const style = window.getComputedStyle(el);
    const overflowY = style.overflowY;
    if ((overflowY === "auto" || overflowY === "scroll") && el.scrollHeight > el.clientHeight + 2) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

export function AppShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [apiStatus, setApiStatus] = useState("checking");
  const [openAlertCount, setOpenAlertCount] = useState(0);
  const location = useLocation();
  const isHome = location.pathname === "/";
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [location.pathname]);

  useEffect(() => {
    if (shouldReduceMotion) return undefined;

    let currentY = window.scrollY;
    let targetY = window.scrollY;
    let rafId = null;
    let lastTime = 0;
    let syncingFromRaf = false;

    const getMaxScroll = () =>
      Math.max(0, document.documentElement.scrollHeight - window.innerHeight);

    const step = (now) => {
      const dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 1 / 60;
      lastTime = now;
      const maxScroll = getMaxScroll();
      targetY = Math.max(0, Math.min(targetY, maxScroll));

      const diff = targetY - currentY;
      if (Math.abs(diff) < 0.35) {
        currentY = targetY;
        syncingFromRaf = true;
        window.scrollTo({ top: currentY, behavior: "instant" });
        syncingFromRaf = false;
        rafId = null;
        lastTime = 0;
        return;
      }

      // Frame-rate-independent damping for 60Hz/120Hz fluidity
      const factor = 1 - Math.exp(-dt * 11.5);
      currentY += diff * factor;

      syncingFromRaf = true;
      window.scrollTo({ top: currentY, behavior: "instant" });
      syncingFromRaf = false;

      rafId = window.requestAnimationFrame(step);
    };

    const onWheel = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      if (hasScrollableAncestor(e.target)) return;

      const maxScroll = getMaxScroll();
      if (maxScroll <= 0) return;

      e.preventDefault();
      let delta = e.deltaY;
      if (e.deltaMode === 1) delta *= 32;
      else if (e.deltaMode === 2) delta *= window.innerHeight;

      if (rafId === null) {
        currentY = window.scrollY;
        targetY = currentY;
      }
      targetY = Math.max(0, Math.min(maxScroll, targetY + delta));

      if (rafId === null) {
        lastTime = 0;
        rafId = window.requestAnimationFrame(step);
      }
    };

    const onNativeScroll = () => {
      if (syncingFromRaf) return;
      currentY = window.scrollY;
      targetY = window.scrollY;
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("scroll", onNativeScroll, { passive: true });
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("scroll", onNativeScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [shouldReduceMotion]);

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
          setOpenAlertCount(summary?.open_alert_count || 0);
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
    <div className="min-h-screen bg-canvas text-ink">
      <Sidebar
        openAlertCount={openAlertCount}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="lg:pl-[232px] min-h-screen flex flex-col">
        <div className="relative flex-1 flex flex-col">
          <TopBar
            apiStatus={apiStatus}
            onOpenMobileMenu={() => setMobileOpen(true)}
            overlay={isHome}
          />
          <main className={isHome ? "flex-1" : "flex-1 px-4 py-6 lg:px-7 max-w-[1440px] w-full mx-auto"}>
            <Outlet />
          </main>
        </div>

        <footer className="border-t border-line px-4 py-3.5 lg:px-7 text-[11px] text-inkDim flex flex-wrap items-center justify-between gap-2">
          <span>Canopy ai Biodiversity Research Platform</span>
          <div className="flex items-center gap-4">
            <a href="/terms" className="hover:text-inkMuted">Terms</a>
            <a href="/privacy" className="hover:text-inkMuted">Privacy</a>
            <span>Automated outputs require expert verification</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
