import { motion, useReducedMotion } from "framer-motion";
import { useLocation, useOutlet } from "react-router-dom";
import { STACK_INDEX_BY_PATH, StackedWorkspace } from "./StackedWorkspace";

const APPLE_EASE_OUT = [0.22, 1, 0.36, 1];

export function PageTransitionStage() {
  const location = useLocation();
  const outlet = useOutlet();
  const shouldReduceMotion = useReducedMotion();

  if (STACK_INDEX_BY_PATH.has(location.pathname)) {
    return <StackedWorkspace />;
  }

  const standaloneFrame = (
    <div className="px-3 sm:px-5 lg:px-6 py-4">
      <div className="mx-auto max-w-[1440px] rounded-2xl border border-[#1E2E24] bg-[#090D0B] px-4 py-6 lg:px-7 shadow-[0_12px_36px_rgba(0,0,0,0.72)]">
        {outlet}
      </div>
    </div>
  );

  if (shouldReduceMotion) {
    return (
      <div className="relative flex-1 bg-[radial-gradient(ellipse_at_top,#0F1C14_0%,#070B08_58%,#050806_100%)]">
        {standaloneFrame}
      </div>
    );
  }

  return (
    <div className="relative flex-1 overflow-x-clip bg-[radial-gradient(ellipse_at_top,#0F1C14_0%,#070B08_58%,#050806_100%)]">
      <motion.div
        key={location.pathname}
        initial={{ opacity: 0, x: 20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{
          duration: 0.28,
          ease: APPLE_EASE_OUT,
          opacity: { duration: 0.22, ease: APPLE_EASE_OUT }
        }}
      >
        {standaloneFrame}
      </motion.div>
    </div>
  );
}
