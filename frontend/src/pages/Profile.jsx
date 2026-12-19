import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { User } from "lucide-react";
import { fetchDashboardSummary } from "../services/dashboardService";
import { NoticeBanner } from "../components/common/StateViews";

export default function Profile() {
  const [summary, setSummary] = useState(null);

  useEffect(() => {
    fetchDashboardSummary()
      .then(setSummary)
      .catch(() => setSummary(null));
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="max-w-3xl space-y-5"
    >
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Profile</h1>
        <p className="mt-1 text-xs text-inkMuted">
          Researcher session status and live workspace overview.
        </p>
      </div>

      <motion.section
        initial={{ opacity: 0, y: 12 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
        className="rounded-xl border border-line bg-surface p-5 shadow-card flex items-center gap-4"
      >
        <span className="flex h-14 w-14 items-center justify-center rounded-full border border-accent/40 bg-accentMuted text-accent">
          <User className="h-7 w-7" />
        </span>
        <div>
          <h2 className="text-base font-semibold text-ink">Local Research Session</h2>
          <p className="text-xs text-inkMuted">Role: Unauthenticated Local Prototype</p>
        </div>
      </motion.section>

      <NoticeBanner tone="info" title="Account Integration">
        No backend login API is currently exposed by the FastAPI service. Once authentication is
        enabled on the backend, this view will display the signed-in researcher profile and permissions.
      </NoticeBanner>

      {summary && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.38, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
          className="grid grid-cols-2 sm:grid-cols-3 gap-3"
        >
          <div className="rounded-xl border border-line bg-surface p-4 transition-colors hover:border-lineStrong">
            <div className="text-[11px] text-inkDim">Total Observations</div>
            <div className="mt-1 font-mono text-xl font-semibold text-ink">{summary.total_observations}</div>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4 transition-colors hover:border-lineStrong">
            <div className="text-[11px] text-inkDim">Unknown Candidates</div>
            <div className="mt-1 font-mono text-xl font-semibold text-warn">{summary.unknown_candidate_count}</div>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4 transition-colors hover:border-lineStrong">
            <div className="text-[11px] text-inkDim">Open Alerts</div>
            <div className="mt-1 font-mono text-xl font-semibold text-accent">{summary.open_alert_count}</div>
          </div>
        </motion.section>
      )}
    </motion.div>
  );
}
