import { getPriorityMeta, getStatusMeta } from "../../utils/formatters";

export function StatusBadge({ status }) {
  const meta = getStatusMeta(status);
  return (
    <span className={`inline-block border px-2 py-0.5 text-[11px] font-medium tracking-wide uppercase ${meta.className}`}>
      {meta.label}
    </span>
  );
}

export function PriorityBadge({ category, score }) {
  const meta = getPriorityMeta(category);
  return (
    <span className={`inline-block border px-2 py-0.5 text-[11px] font-medium tracking-wide uppercase ${meta.className}`}>
      {meta.label}
      {score !== undefined && score !== null ? ` (${Number(score).toFixed(0)})` : ""}
    </span>
  );
}
