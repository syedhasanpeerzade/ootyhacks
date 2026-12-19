import { Link, NavLink } from "react-router-dom";
import {
  ArrowRight,
  Bell,
  Compass,
  FlaskConical,
  GitBranch,
  Home,
  Leaf,
  MapPin,
  Network,
  ScanSearch,
  SearchCode,
  Settings,
  User
} from "lucide-react";

const PRIMARY_LINKS = [
  { to: "/", label: "Home", icon: Home, end: true },
  { to: "/research", label: "Research", icon: SearchCode },
  { to: "/discovery-queue", label: "Discovery Queue", icon: ScanSearch },
  { to: "/evidence-inspector", label: "Evidence Inspector", icon: Compass },
  { to: "/cluster-explorer", label: "Cluster Explorer", icon: Network },
  { to: "/corridor-trends", label: "Corridor & Trends", icon: GitBranch },
  { to: "/validation-lab", label: "Validation Lab", icon: FlaskConical },
  { to: "/field-research", label: "Field Research", icon: MapPin }
];

export function Sidebar({ openAlertCount = 0, mobileOpen, onCloseMobile }) {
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
        className={`fixed inset-y-0 left-0 z-40 flex w-[232px] flex-col border-r border-line bg-sidebar transition-transform duration-200 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        {/* Brand */}
        <Link
          to="/"
          onClick={onCloseMobile}
          className="flex h-16 items-center gap-2.5 px-5 shrink-0"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accentMuted text-accent">
            <Leaf className="h-5 w-5" />
          </span>
          <span className="text-[15px] font-semibold tracking-tight text-ink">
            Canopy <span className="text-accent">ai</span>
          </span>
        </Link>

        {/* Primary Nav */}
        <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-0.5" aria-label="Primary navigation">
          {PRIMARY_LINKS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onCloseMobile}
              className={({ isActive }) =>
                `relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] font-medium transition-colors ${
                  isActive
                    ? "bg-[#161F1A] text-ink"
                    : "text-inkMuted hover:bg-surfaceHover/60 hover:text-ink"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-accent" />
                  )}
                  <Icon className={`h-4 w-4 shrink-0 ${isActive ? "text-accent" : "text-inkDim"}`} />
                  <span className="truncate">{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>

        {/* Secondary Nav */}
        <div className="border-t border-line px-3 py-3 space-y-0.5">
          <NavLink
            to="/settings"
            onClick={onCloseMobile}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors ${
                isActive ? "bg-[#161F1A] text-ink" : "text-inkMuted hover:bg-surfaceHover/60 hover:text-ink"
              }`
            }
          >
            <Settings className="h-4 w-4 text-inkDim" />
            <span>Settings</span>
          </NavLink>

          <NavLink
            to="/alerts"
            onClick={onCloseMobile}
            className={({ isActive }) =>
              `flex items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium transition-colors ${
                isActive ? "bg-[#161F1A] text-ink" : "text-inkMuted hover:bg-surfaceHover/60 hover:text-ink"
              }`
            }
          >
            <span className="flex items-center gap-3">
              <Bell className="h-4 w-4 text-inkDim" />
              <span>Notifications</span>
            </span>
            {openAlertCount > 0 && (
              <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-accent px-1.5 text-[10px] font-semibold text-canvas">
                {openAlertCount}
              </span>
            )}
          </NavLink>

          <NavLink
            to="/profile"
            onClick={onCloseMobile}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors ${
                isActive ? "bg-[#161F1A] text-ink" : "text-inkMuted hover:bg-surfaceHover/60 hover:text-ink"
              }`
            }
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-surfaceHover text-ink">
              <User className="h-3 w-3" />
            </span>
            <span>Profile</span>
          </NavLink>
        </div>

        {/* Explore the Unknown atmospheric card */}
        <div className="p-3 pt-1">
          <Link
            to="/discovery-queue"
            onClick={onCloseMobile}
            className="group relative block h-24 overflow-hidden rounded-xl border border-line bg-surface"
          >
            <img
              src="/images/forest-card.jpg"
              alt="Misty forest canopy"
              className="h-full w-full object-cover opacity-70 transition-transform duration-300 group-hover:scale-105"
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
            <div className="absolute inset-x-3 bottom-2.5 flex items-end justify-between">
              <div className="text-[12px] font-semibold leading-tight text-ink">
                Explore the
                <br />
                Unknown
              </div>
              <ArrowRight className="h-4 w-4 text-ink transition-transform group-hover:translate-x-0.5" />
            </div>
          </Link>
        </div>
      </aside>
    </>
  );
}
