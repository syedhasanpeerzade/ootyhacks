import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PageHelp } from "../components/common/StateViews";
import AudioIntelligence from "./AudioIntelligence";
import VisualIntelligence from "./VisualIntelligence";

export default function ValidationLab() {
  const [searchParams, setSearchParams] = useSearchParams();
  const modeParam = searchParams.get("mode");
  const [mode, setMode] = useState(modeParam === "visual" ? "visual" : "audio");

  useEffect(() => {
    if (modeParam === "audio" || modeParam === "visual") {
      setMode(modeParam);
    }
  }, [modeParam]);

  const handleModeChange = (nextMode) => {
    setMode(nextMode);
    setSearchParams({ mode: nextMode });
  };

  return (
    <div className="space-y-5">
      <div className="snap-section space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ink">Validation Lab</h1>
            <p className="mt-1 text-xs text-inkMuted">
              Upload a wildlife recording or camera-trap photo to identify species and flag uncertain detections for review.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Analysis modality"
            className="flex rounded-lg border border-line bg-surface p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "audio"}
              onClick={() => handleModeChange("audio")}
              className={`rounded-md px-4 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                mode === "audio" ? "bg-accentMuted text-accent" : "text-inkMuted hover:text-ink"
              }`}
            >
              Audio Recording
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "visual"}
              onClick={() => handleModeChange("visual")}
              className={`rounded-md px-4 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                mode === "visual" ? "bg-accentMuted text-accent" : "text-inkMuted hover:text-ink"
              }`}
            >
              Camera-Trap Photo
            </button>
          </div>
        </div>
        <PageHelp featureKey="validationLab" />
        <div className="rounded-xl border border-accent/30 bg-surfaceAlt px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-inkMuted">
            Want to combine <strong className="text-ink">Live Camera, Photos, Animal Audio, Voice Dictation, Video, Text &amp; GPS</strong> across all 12 specialist AI agents?
          </span>
          <Link
            to="/multimodal-intelligence"
            className="rounded-lg bg-accent px-3 py-1.5 font-semibold text-canvas hover:bg-accent/90 transition-colors"
          >
            Open 12-Agent Multimodal Studio →
          </Link>
        </div>
      </div>

      {mode === "audio" ? <AudioIntelligence /> : <VisualIntelligence />}
    </div>
  );
}
