import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Menu, Search, Sun, User } from "lucide-react";

export function TopBar({ apiStatus, onOpenMobileMenu, overlay = false }) {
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

  return (
    <header
      className={`z-20 flex h-16 items-center justify-between gap-4 px-4 lg:px-7 ${
        overlay
          ? "absolute inset-x-0 top-0 bg-gradient-to-b from-black/55 to-transparent"
          : "sticky top-0 border-b border-line bg-canvas/95 backdrop-blur-sm"
      }`}
    >
      <div className="flex items-center gap-3 flex-1 max-w-md">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="inline-flex lg:hidden items-center justify-center rounded-lg border border-lineStrong bg-surface/80 p-2 text-inkMuted hover:text-ink"
        >
          <Menu className="h-4 w-4" />
        </button>

        <form onSubmit={handleSearch} className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-inkMuted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search species, regions or observations..."
            aria-label="Search species, regions or observations"
            className="w-full rounded-full border border-white/15 bg-black/45 py-2 pl-9 pr-4 text-[12.5px] text-ink placeholder:text-inkMuted backdrop-blur-md focus:border-accent/60 focus:outline-none"
          />
        </form>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <span
          className={`hidden sm:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium backdrop-blur-md ${
            apiStatus === "connected"
              ? "border-accent/40 bg-black/45 text-accent"
              : "border-warn/40 bg-black/45 text-warn"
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
          title="Display settings"
          onClick={() => navigate("/settings")}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/40 text-inkMuted hover:text-ink backdrop-blur-md"
        >
          <Sun className="h-4 w-4" />
        </button>

        <Link
          to="/profile"
          title="Researcher profile"
          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-accent/40 bg-surfaceHover text-ink hover:border-accent"
        >
          <User className="h-4 w-4" />
        </Link>
      </div>
    </header>
  );
}
