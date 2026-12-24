import { memo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { HelpCircle, Info, Menu, Search, Sun, User, X } from "lucide-react";

export const TopBar = memo(function TopBar({
  apiStatus,
  apiSummary,
  onOpenMobileMenu,
  onOpenGuide,
  overlay = false
}) {
  const [query, setQuery] = useState("");
  const navigate = useNavigate();

  const handleSearch = (e) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      navigate(`/research?q=${encodeURIComponent(trimmed)}`);
    } else {
      navigate("/research");
    }
  };

  const demoCount = apiSummary?.demo_observation_count ?? 0;
  const totalCount = apiSummary?.total_observations ?? 0;

  const statusMeta =
    apiStatus === "connected"
      ? {
          label: "Live API",
          pill: "border-accent/40 bg-black/60 text-accent",
          dot: "bg-accent",
          tooltip:
            demoCount > 0
              ? `Backend connected · showing ${demoCount} sample Western Ghats records.`
              : totalCount > 0
                ? `Backend connected · ${totalCount} Western Ghats records loaded.`
                : "Backend connected · live biodiversity database ready."
        }
      : apiStatus === "checking"
        ? {
            label: "Connecting",
            pill: "border-lineStrong bg-black/60 text-inkMuted",
            dot: "bg-inkMuted animate-pulse",
            tooltip: "Checking connection to FastAPI backend..."
          }
        : {
            label: "API Error",
            pill: "border-danger/50 bg-black/65 text-danger",
            dot: "bg-danger",
            tooltip: "Backend server unreachable. Start FastAPI and refresh."
          };

  return (
    <header
      data-app-topbar="true"
      className={`z-50 flex h-16 items-center justify-between gap-4 px-4 lg:px-7 ${
        overlay
          ? "absolute inset-x-0 top-0 bg-gradient-to-b from-black/60 to-transparent"
          : "sticky top-0 border-b border-line bg-canvas"
      }`}
    >
      <div className="flex items-center gap-3 flex-1">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="inline-flex lg:hidden items-center gap-1.5 rounded-lg border border-[#2D4737] bg-[#0B110E]/90 px-2.5 py-1.5 text-[11.5px] font-medium text-ink hover:border-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Menu className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Menu</span>
        </button>

        {/* Status badge + hover/focus-only tooltip */}
        <div className="relative hidden sm:inline-flex items-center group">
          <div
            tabIndex={0}
            role="status"
            aria-label={`${statusMeta.label}. ${statusMeta.tooltip}`}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${statusMeta.pill}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} />
            <span>{statusMeta.label}</span>
            <Info className="h-3 w-3 opacity-80" aria-hidden="true" />
          </div>
          <div
            role="tooltip"
            className="pointer-events-none absolute left-0 top-full z-40 mt-2 w-60 rounded-lg border border-lineStrong bg-surface/95 px-3 py-2 text-[11px] leading-snug text-inkMuted shadow-card opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
          >
            {statusMeta.tooltip}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <form onSubmit={handleSearch} className="relative w-44 sm:w-64 md:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-inkMuted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search species, regions..."
            aria-label="Search species, regions or observations"
            className="w-full rounded-full border border-[#2D4737] bg-[#0B110E]/90 py-1.5 pl-9 pr-7 text-[12.5px] text-ink placeholder:text-[#9CB0A5] shadow-[inset_0_1px_2px_rgba(0,0,0,0.45)] focus:border-accent/70 focus:bg-[#0B110E] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search query"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-inkMuted hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </form>

        {onOpenGuide && (
          <button
            type="button"
            onClick={onOpenGuide}
            title="How Canopy AI works"
            className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-[#2D4737] bg-[#0B110E]/85 px-3 py-1.5 text-[11.5px] font-medium text-inkMuted hover:border-[#3D5748] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors"
          >
            <HelpCircle className="h-3.5 w-3.5 text-current" aria-hidden="true" />
            <span>Guide</span>
          </button>
        )}

        <button
          type="button"
          title="Backend & display settings"
          aria-label="Open settings"
          onClick={() => navigate("/settings")}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/55 text-inkMuted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Sun className="h-4 w-4" />
        </button>

        <Link
          to="/profile"
          title="Researcher profile"
          aria-label="Researcher profile"
          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-accent/40 bg-surfaceHover text-ink hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <User className="h-4 w-4" />
        </Link>
      </div>
    </header>
  );
});
