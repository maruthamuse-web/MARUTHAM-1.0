import { Eye, FlaskConical, Lock, X } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useDemoSimulator, DEMO_SCENARIO_LABELS } from "../context/DemoSimulatorContext";

export function DemoModeBanner() {
  const {
    demo,
    isDemoActive,
    isPublicDemoMode,
    publicDemoBannerDismissed,
    dismissPublicDemoBanner,
    exitDemoMode,
  } = useDemoSimulator();
  const location = useLocation();
  const isAdminRoute = location.pathname.startsWith("/console") || location.pathname.startsWith("/admin");

  if (isDemoActive && demo.scenario) {
    const info = DEMO_SCENARIO_LABELS[demo.scenario];
    return (
      <div
        role="region"
        aria-label="Admin demo simulator active"
        className="bg-amber-950 text-amber-50 border-b border-amber-700 px-4 py-2 text-xs"
      >
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-amber-300 shrink-0" />
            <span>
              <strong className="uppercase tracking-wide text-amber-300">DEMO MODE</strong>
              {" · "}
              <strong>{info.title}</strong> — Synthetic scenario isolated from live farm databases.
            </span>
          </div>
          <button
            type="button"
            onClick={exitDemoMode}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-300 text-amber-950 font-semibold hover:bg-amber-200 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
            <span>Exit Demo Mode</span>
          </button>
        </div>
      </div>
    );
  }

  if (isPublicDemoMode && !isAdminRoute && !publicDemoBannerDismissed) {
    return (
      <div
        role="region"
        aria-label="Public read-only demonstration mode"
        className="bg-[#14532D] text-white border-b border-[#166534] px-4 py-2 text-xs"
      >
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Eye className="w-4 h-4 text-[#86EFAC] shrink-0" />
            <span className="leading-snug">
              <strong className="uppercase tracking-wide text-[#86EFAC]">
                Public Read-Only Demo
              </strong>
              {" · "}
              Exploring MARUTHAM with realistic sample farm records. Live weather, crop library, schemes &amp; marketplace are real; interactive edits stay isolated in your browser without changing live databases.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/sign-in"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white text-[#14532D] font-semibold hover:bg-[#DCFCE7] transition-colors"
            >
              <Lock className="w-3 h-3" />
              <span>Farmer Sign In</span>
            </Link>
            <button
              type="button"
              onClick={dismissPublicDemoBanner}
              aria-label="Dismiss demonstration banner"
              className="p-1 rounded-md text-[#BBF7D0] hover:bg-[#166534] transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
