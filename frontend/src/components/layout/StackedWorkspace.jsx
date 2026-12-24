import { useMemo } from "react";
import { useLocation } from "react-router-dom";
import Dashboard from "../../pages/Dashboard";
import Research from "../../pages/Research";
import DiscoveryEngine from "../../pages/DiscoveryEngine";
import EvidenceInspector from "../../pages/EvidenceInspector";
import ValidationLab from "../../pages/ValidationLab";
import { StackedDeck } from "../StackedDeck";

export const STACKED_ROUTES = [
  { key: "home", path: "/", id: "overview", label: "Overview", subtitle: "Live biodiversity summary, telemetry & map" },
  { key: "research", path: "/research", id: "research", label: "Research", subtitle: "Searchable observation archive & species catalog" },
  { key: "discoveryQueue", path: "/discovery-queue", id: "discovery-queue", label: "Discovery Queue", subtitle: "Unfamiliar biological candidates awaiting review" },
  { key: "evidenceInspector", path: "/evidence-inspector", id: "evidence-inspector", label: "Evidence Inspector", subtitle: "Single-record proof & cross-modal fusion" },
  { key: "clusterExplorer", path: "/cluster-explorer", id: "cluster-explorer", label: "Cluster Explorer", subtitle: "DBSCAN similarity grouping across unknown calls & photos" },
  { key: "validationLab", path: "/validation-lab", id: "validation-lab", label: "Validation Lab", subtitle: "Upload wildlife audio or camera-trap imagery" }
];

export const STACK_INDEX_BY_PATH = new Map(STACKED_ROUTES.map((item, idx) => [item.path, idx]));

// Static page instances created once so scrolling or active index updates never remount card state
const STATIC_PANEL_VIEWS = [
  <Dashboard key="panel-overview" />,
  <Research key="panel-research" />,
  <DiscoveryEngine key="panel-queue" mode="queue" />,
  <EvidenceInspector key="panel-evidence" />,
  <DiscoveryEngine key="panel-cluster" mode="cluster" />,
  <ValidationLab key="panel-validation" />
];

export function StackedWorkspace() {
  const location = useLocation();

  const cards = useMemo(
    () =>
      STACKED_ROUTES.map((route, index) => ({
        key: route.key,
        id: route.id,
        path: route.path,
        title: route.label,
        subtitle: route.subtitle,
        content: STATIC_PANEL_VIEWS[index]
      })),
    []
  );

  return (
    <StackedDeck
      cards={cards}
      activePathname={location.pathname}
      activeHash={location.hash}
    />
  );
}
