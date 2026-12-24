import { MotionConfig } from "framer-motion";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/layout/AppShell";
import Dashboard from "./pages/Dashboard";
import Research from "./pages/Research";
import DiscoveryEngine from "./pages/DiscoveryEngine";
import EvidenceInspector from "./pages/EvidenceInspector";
import CorridorTrends from "./pages/CorridorTrends";
import ValidationLab from "./pages/ValidationLab";
import FieldResearch from "./pages/FieldResearch";
import GhostPopulation from "./pages/GhostPopulation";
import MultimodalIntelligence from "./pages/MultimodalIntelligence";
import InvestigationAlerts from "./pages/InvestigationAlerts";
import Settings from "./pages/Settings";
import Profile from "./pages/Profile";
import TermsAndConditions from "./pages/TermsAndConditions";
import PrivacyPolicy from "./pages/PrivacyPolicy";

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/research" element={<Research />} />
            <Route path="/discovery-queue" element={<DiscoveryEngine />} />
            <Route path="/evidence-inspector" element={<EvidenceInspector />} />
            <Route path="/cluster-explorer" element={<DiscoveryEngine />} />
            <Route path="/corridor-trends" element={<CorridorTrends />} />
            <Route path="/validation-lab" element={<ValidationLab />} />
            <Route path="/multimodal-intelligence" element={<MultimodalIntelligence />} />
            <Route path="/field-research" element={<FieldResearch />} />
            <Route path="/ghost-population" element={<GhostPopulation />} />
            <Route path="/alerts" element={<InvestigationAlerts />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/terms" element={<TermsAndConditions />} />
            <Route path="/privacy" element={<PrivacyPolicy />} />
            {/* Legacy routes redirected smoothly */}
            <Route path="/audio" element={<Navigate to="/validation-lab" replace />} />
            <Route path="/visual" element={<Navigate to="/validation-lab" replace />} />
            <Route path="/discoveries" element={<Navigate to="/discovery-queue" replace />} />
            <Route path="/observations" element={<Navigate to="/research" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </MotionConfig>
  );
}
