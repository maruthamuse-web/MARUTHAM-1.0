import { Play, PowerOff, Sparkles } from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  DEMO_SCENARIO_LABELS,
  useDemoSimulator,
  type DemoScenarioId,
} from "../../context/DemoSimulatorContext";

export function AdminDemoSimulatorPanel() {
  const navigate = useNavigate();
  const { demo, isDemoActive, activateDemoScenario, exitDemoMode } = useDemoSimulator();

  const handleLaunchScenario = (scenarioId: DemoScenarioId) => {
    activateDemoScenario(scenarioId);
    const meta = DEMO_SCENARIO_LABELS[scenarioId];
    navigate(meta.route);
  };

  return (
    <section className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EEF4EE] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#D97706]" />
            <h2 className="font-display text-lg font-bold text-[#0F1F14]">
              Admin-Only Field Demo Scenario Simulator
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-[#4B5E50] max-w-2xl">
            Safely demonstrate field scenarios during reviews or stakeholder walkthroughs without writing any fake records to production databases. Launching any scenario enables a top warning banner with a one-click Exit Demo Mode control.
          </p>
        </div>

        {isDemoActive && (
          <button
            type="button"
            onClick={exitDemoMode}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#991B1B] text-white text-xs font-semibold min-h-[38px]"
          >
            <PowerOff className="w-3.5 h-3.5" />
            <span>Exit Active Demo ({demo.scenario})</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {(Object.keys(DEMO_SCENARIO_LABELS) as DemoScenarioId[]).map((scenarioId) => {
          const item = DEMO_SCENARIO_LABELS[scenarioId];
          const active = isDemoActive && demo.scenario === scenarioId;
          return (
            <div
              key={scenarioId}
              className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                active
                  ? "border-[#D97706] bg-[#FFFBEB]"
                  : "border-[#E2ECE2] bg-[#FAFDFA]"
              }`}
            >
              <div className="space-y-1.5">
                <p className="text-[11px] font-mono text-[#5E7263]">Route: {item.route}</p>
                <h3 className="font-display text-sm font-bold text-[#0F1F14]">{item.title}</h3>
                <p className="text-xs text-[#4B5E50] leading-relaxed">{item.summary}</p>
              </div>
              <button
                type="button"
                onClick={() => handleLaunchScenario(scenarioId)}
                className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold min-h-[38px] ${
                  active
                    ? "bg-[#D97706] text-white"
                    : "bg-[#14532D] hover:bg-[#166534] text-white"
                }`}
              >
                <Play className="w-3.5 h-3.5" />
                <span>{active ? "Open Active Scenario" : "Launch Scenario"}</span>
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
