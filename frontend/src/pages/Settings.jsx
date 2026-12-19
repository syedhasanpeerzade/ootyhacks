import { motion } from "framer-motion";
import { API_BASE_URL } from "../services/api";
import { NoticeBanner } from "../components/common/StateViews";

export default function Settings() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="max-w-3xl space-y-5"
    >
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Settings</h1>
        <p className="mt-1 text-xs text-inkMuted">
          Runtime connection details and deployment security status for the connected FastAPI backend.
        </p>
      </div>

      <motion.section
        initial={{ opacity: 0, y: 12 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
        className="rounded-xl border border-line bg-surface p-5 shadow-card space-y-3"
      >
        <h2 className="text-sm font-semibold text-ink">Backend Connection</h2>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surfaceAlt px-4 py-3 text-xs">
          <span className="text-inkMuted">Configured API Base URL</span>
          <code className="font-mono text-accent">{API_BASE_URL}</code>
        </div>
        <p className="text-[11px] text-inkDim">
          Update <code className="font-mono text-ink">VITE_API_BASE_URL</code> in{" "}
          <code className="font-mono text-ink">frontend/.env</code> and restart the Vite server to point to a different backend host.
        </p>
      </motion.section>

      <motion.section
        initial={{ opacity: 0, y: 12 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.36, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
        className="rounded-xl border border-line bg-surface p-5 shadow-card space-y-3"
      >
        <h2 className="text-sm font-semibold text-ink">Authentication &amp; Security Status</h2>
        <NoticeBanner tone="warn" title="Prototype Mode">
          The existing FastAPI backend does not currently expose authentication or RBAC endpoints.
          Before deploying to production, add server-side authentication, restrict CORS origins,
          enforce upload size/MIME checks, and enable HTTPS.
        </NoticeBanner>
      </motion.section>
    </motion.div>
  );
}
