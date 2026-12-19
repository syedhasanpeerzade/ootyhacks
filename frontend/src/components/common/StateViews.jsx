export function NoticeBanner({ tone = "info", title, children }) {
  const styles =
    tone === "warn"
      ? "border-warn/50 bg-warn/10 text-[#E5C57B]"
      : tone === "error"
        ? "border-danger/60 bg-danger/10 text-[#E5A39F]"
        : "border-lineStrong bg-surfaceAlt text-inkMuted";

  return (
    <div className={`border px-3.5 py-2.5 text-xs leading-relaxed ${styles}`} role="status">
      {title && <span className="font-semibold text-ink mr-1.5">{title}:</span>}
      {children}
    </div>
  );
}

export function LoadingState({ label = "Loading data from backend..." }) {
  return (
    <div className="border border-line bg-surface px-4 py-8 text-center text-sm text-inkMuted">
      <div className="inline-block h-4 w-4 animate-spin border-2 border-lineStrong border-t-accent align-middle mr-2.5" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return (
    <div className="border border-danger/60 bg-danger/10 px-4 py-4 text-sm text-[#E5A39F]">
      <div className="font-medium mb-1">Backend Request Error</div>
      <div className="text-xs text-[#E5A39F]/90 mb-3">{message}</div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="border border-danger/70 bg-canvas px-3 py-1.5 text-xs font-medium text-ink hover:bg-surfaceHover transition-colors"
        >
          Retry Request
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title = "No records found", description }) {
  return (
    <div className="border border-line bg-surface px-4 py-8 text-center">
      <p className="text-sm font-medium text-ink">{title}</p>
      {description && <p className="mt-1 text-xs text-inkMuted">{description}</p>}
    </div>
  );
}
