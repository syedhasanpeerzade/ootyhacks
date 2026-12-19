import { useState } from "react";
import { motion } from "framer-motion";
import AudioIntelligence from "./AudioIntelligence";
import VisualIntelligence from "./VisualIntelligence";

export default function ValidationLab() {
  const [mode, setMode] = useState("audio");

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-5"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Validation Lab</h1>
          <p className="mt-1 text-xs text-inkMuted">
            Upload audio recordings or camera-trap images to run backend inference and inspect AI evidence.
          </p>
        </div>

        <div className="flex rounded-lg border border-line bg-surface p-1">
          <button
            type="button"
            onClick={() => setMode("audio")}
            className={`rounded-md px-4 py-1.5 text-xs font-medium transition-colors ${
              mode === "audio" ? "bg-accentMuted text-accent" : "text-inkMuted hover:text-ink"
            }`}
          >
            Audio Intelligence
          </button>
          <button
            type="button"
            onClick={() => setMode("visual")}
            className={`rounded-md px-4 py-1.5 text-xs font-medium transition-colors ${
              mode === "visual" ? "bg-accentMuted text-accent" : "text-inkMuted hover:text-ink"
            }`}
          >
            Visual Intelligence
          </button>
        </div>
      </div>

      {mode === "audio" ? <AudioIntelligence /> : <VisualIntelligence />}
    </motion.div>
  );
}
