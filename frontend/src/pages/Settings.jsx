import { API_BASE_URL } from "../services/api";
import { NoticeBanner } from "../components/common/StateViews";
import { SmoothScrollSection } from "../components/common/SmoothScrollSection";

export default function Settings() {
  return (
    <div className="max-w-3xl space-y-5">
      <div className="snap-section">
        <h1 className="text-2xl font-bold tracking-tight text-ink">Settings</h1>
        <p className="mt-1 text-xs text-inkMuted">
          Runtime connection details and deployment security status for the connected FastAPI backend.
        </p>
      </div>

      <SmoothScrollSection snap className="rounded-xl border border-line bg-surface p-5 shadow-card space-y-3">
        <h2 className="text-sm font-semibold text-ink">Backend Connection</h2>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surfaceAlt px-4 py-3 text-xs">
          <span className="text-inkMuted">Configured API Base URL</span>
          <code className="font-mono text-accent">{API_BASE_URL}</code>
        </div>
        <p className="text-[11px] text-inkDim">
          Update <code className="font-mono text-ink">VITE_API_BASE_URL</code> in{" "}
          <code className="font-mono text-ink">frontend/.env</code> and restart the Vite server to point to a different backend host.
        </p>
      </SmoothScrollSection>

      <SmoothScrollSection snap className="rounded-xl border border-line bg-surface p-5 shadow-card space-y-3">
        <h2 className="text-sm font-semibold text-ink">Authentication &amp; Security Status</h2>
        <NoticeBanner tone="warn" title="Prototype Mode">
          The existing FastAPI backend does not currently expose authentication or RBAC endpoints.
          Before deploying to production, add server-side authentication, restrict CORS origins,
          enforce upload size/MIME checks, and enable HTTPS.
        </NoticeBanner>
      </SmoothScrollSection>
    </div>
  );
}
