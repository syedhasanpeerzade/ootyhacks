import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, ArrowRight, ChevronDown, HelpCircle, Info, X } from "lucide-react";
import { FEATURE_GUIDE } from "../../utils/featureGuide";

export function InfoTip({ text, label = "More information" }) {
  const [open, setOpen] = useState(false);
  const tipId = useId();
  const containerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onClickOutside);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onClickOutside);
    };
  }, [open]);

  return (
    <span
      ref={containerRef}
      className="relative inline-flex items-center align-middle"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? tipId : undefined}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-inkDim hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>

      {open && (
        <span
          id={tipId}
          role="tooltip"
          className="absolute bottom-full left-1/2 z-50 mb-2 w-56 -translate-x-1/2 rounded-lg border border-lineStrong bg-[#0E1511] px-3 py-2 text-[11px] font-normal normal-case tracking-normal leading-relaxed text-ink shadow-card"
        >
          {text}
        </span>
      )}
    </span>
  );
}

export function PageHelp({ featureKey }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const guide = FEATURE_GUIDE[featureKey];

  if (!guide) return null;

  return (
    <div className="space-y-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-1.5 rounded-full border border-lineStrong bg-surface px-3 py-1 text-[11.5px] font-medium text-inkMuted hover:border-accent/50 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors"
      >
        <HelpCircle className="h-3.5 w-3.5 text-accent" />
        <span>How does this work?</span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-inkDim transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          id={panelId}
          className="rounded-xl border border-lineStrong bg-surfaceAlt p-4 text-xs space-y-3"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-accent">
                What it does
              </div>
              <p className="mt-1 text-inkMuted leading-relaxed">{guide.whatItDoes}</p>
            </div>
            <div>
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-accent">
                When to use it
              </div>
              <p className="mt-1 text-inkMuted leading-relaxed">{guide.whenToUse}</p>
            </div>
            <div>
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-inkDim">
                What you can do here
              </div>
              <p className="mt-1 text-inkMuted leading-relaxed">{guide.actions}</p>
            </div>
            <div>
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-inkDim">
                Expected outcome
              </div>
              <p className="mt-1 text-inkMuted leading-relaxed">{guide.outcome}</p>
            </div>
          </div>

          {guide.distinction && (
            <div className="rounded-lg border border-line bg-surface px-3 py-2 text-[11.5px] text-inkMuted">
              <strong className="text-ink">How it differs:</strong> {guide.distinction}
            </div>
          )}

          {guide.examples?.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-inkDim">
                Examples &amp; key terms
              </div>
              <ul className="space-y-1 text-[11.5px] text-inkMuted list-disc list-inside">
                {guide.examples.map((ex) => (
                  <li key={ex}>{ex}</li>
                ))}
              </ul>
            </div>
          )}

          {guide.nextSteps?.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-line">
              <span className="text-[11px] text-inkDim">Related workflow:</span>
              {guide.nextSteps.map((step) => (
                <Link
                  key={step.to}
                  to={step.to}
                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-accent hover:underline"
                >
                  <span>{step.label}</span>
                  <ArrowRight className="h-3 w-3" />
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function Disclosure({ label, summary, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();

  return (
    <div className="rounded-lg border border-line bg-surfaceAlt">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs font-medium text-inkMuted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors"
      >
        <span className="flex items-center gap-2 min-w-0">
          <span className="text-ink">{label}</span>
          {summary && <span className="hidden sm:inline text-[11px] text-inkDim truncate">· {summary}</span>}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-inkDim transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div id={contentId} className="border-t border-line px-3.5 py-3">
          {children}
        </div>
      )}
    </div>
  );
}

export function NoticeBanner({ tone = "info", title, onDismiss, children }) {
  const styles =
    tone === "warn"
      ? "border-warn/50 bg-warn/10 text-[#E5C57B]"
      : tone === "error"
        ? "border-danger/60 bg-danger/10 text-[#E5A39F]"
        : "border-lineStrong bg-surfaceAlt text-inkMuted";

  const Icon = tone === "error" || tone === "warn" ? AlertCircle : Info;

  return (
    <div
      className={`flex items-start justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${styles}`}
      role={tone === "error" ? "alert" : "status"}
    >
      <div className="flex items-start gap-2 min-w-0">
        <Icon className="h-4 w-4 shrink-0 mt-0.5 opacity-90" aria-hidden="true" />
        <div>
          {title && <span className="font-semibold text-ink mr-1.5">{title}:</span>}
          {children}
        </div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notice"
          className="shrink-0 rounded p-0.5 text-inkDim hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

export function LoadingState({ label = "Loading data..." }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-xl border border-line bg-surface px-4 py-10 text-center text-sm text-inkMuted"
    >
      <div className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-lineStrong border-t-accent align-middle mr-2.5" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-danger/60 bg-danger/10 px-4 py-4 text-sm text-[#E5A39F]"
    >
      <div className="font-medium mb-1">Could not load this view</div>
      <div className="text-xs text-[#E5A39F]/90 mb-3">{message}</div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg border border-danger/70 bg-canvas px-3 py-1.5 text-xs font-medium text-ink hover:bg-surfaceHover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors"
        >
          Try Again
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title = "Nothing to show here yet", description, action }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-9 text-center">
      <p className="text-sm font-medium text-ink">{title}</p>
      {description && <p className="mt-1.5 mx-auto max-w-md text-xs text-inkMuted">{description}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
