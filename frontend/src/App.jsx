import { Suspense, lazy } from "react";
import { MotionConfig } from "framer-motion";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/layout/AppShell";
import { LoadingState } from "./components/common/StateViews";
import Dashboard from "./pages/Dashboard";

const Research = lazy(() => import("./pages/Research"));
const DiscoveryEngine = lazy(() => import("./pages/DiscoveryEngine"));
const EvidenceInspector = lazy(() => import("./pages/EvidenceInspector"));
const CorridorTrends = lazy(() => import("./pages/CorridorTrends"));
const ValidationLab = lazy(() => import("./pages/ValidationLab"));
const FieldResearch = lazy(() => import("./pages/FieldResearch"));
const InvestigationAlerts = lazy(() => import("./pages/InvestigationAlerts"));
const Settings = lazy(() => import("./pages/Settings"));
const Profile = lazy(() => import("./pages/Profile"));
const TermsAndConditions = lazy(() => import("./pages/TermsAndConditions"));
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy"));

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <Suspense fallback={<LoadingState label="Loading page..." />}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/research" element={<Research />} />
              <Route path="/discovery-queue" element={<DiscoveryEngine />} />
              <Route path="/evidence-inspector" element={<EvidenceInspector />} />
              <Route path="/cluster-explorer" element={<DiscoveryEngine />} />
              <Route path="/corridor-trends" element={<CorridorTrends />} />
              <Route path="/validation-lab" element={<ValidationLab />} />
              <Route path="/field-research" element={<FieldResearch />} />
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
        </Suspense>
      </BrowserRouter>
    </MotionConfig>
  );
}
