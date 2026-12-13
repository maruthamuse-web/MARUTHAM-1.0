import { FlaskConical, X } from "lucide-react";
import { useDemoSimulator, DEMO_SCENARIO_LABELS } from "../context/DemoSimulatorContext";

export function DemoModeBanner() {
  const {
    demo,
    isDemoActive,
    exitDemoMode,
  } = useDemoSimulator();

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

  return null;
}
