import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { HelpCircle, Menu, Search, Sun, User, X } from "lucide-react";

export function TopBar({ apiStatus, onOpenMobileMenu, onOpenGuide, overlay = false }) {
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

  const apiTitle =
    apiStatus === "connected"
      ? "Connected to FastAPI backend"
      : apiStatus === "checking"
        ? "Checking backend connection..."
        : "Backend server unreachable. Start FastAPI and refresh.";

  return (
    <header
      className={`z-20 flex h-16 items-center justify-between gap-4 px-4 lg:px-7 ${
        overlay
          ? "absolute inset-x-0 top-0 bg-gradient-to-b from-black/60 to-transparent"
          : "sticky top-0 border-b border-line bg-canvas"
      }`}
    >
      <div className="flex items-center gap-3 flex-1 max-w-md">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="inline-flex lg:hidden items-center justify-center rounded-lg border border-lineStrong bg-surface p-2 text-inkMuted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Menu className="h-4 w-4" />
        </button>

        <form onSubmit={handleSearch} className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-inkMuted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search species, habitats, or codes (Enter)..."
            aria-label="Search species, regions or observations"
            className="w-full rounded-full border border-white/15 bg-black/60 py-2 pl-9 pr-8 text-[12.5px] text-ink placeholder:text-inkMuted focus:border-accent/60 focus:outline-none"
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
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        {onOpenGuide && (
          <button
            type="button"
            onClick={onOpenGuide}
            title="How Canopy ai works"
            className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/60 px-2.5 py-1 text-[11px] font-medium text-inkMuted hover:border-accent/50 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors"
          >
            <HelpCircle className="h-3.5 w-3.5 text-accent" />
            <span>Guide</span>
          </button>
        )}

        <span
          title={apiTitle}
          className={`hidden sm:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
            apiStatus === "connected"
              ? "border-accent/40 bg-black/60 text-accent"
              : "border-warn/40 bg-black/60 text-warn"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              apiStatus === "connected" ? "bg-accent" : "bg-warn"
            }`}
          />
          {apiStatus === "connected" ? "Live API" : apiStatus === "checking" ? "Syncing" : "Offline"}
        </span>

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
}
