import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useAuth } from "./AuthContext";

export type DemoScenarioId =
  | "offline_field"
  | "nearby_outbreak"
  | "extreme_weather"
  | "soil_card_ocr"
  | "ndvi_farm_map"
  | "mandi_calculator"
  | "scheme_matching";

export interface DemoSimulatorState {
  active: boolean;
  scenario: DemoScenarioId | null;
  startedAt: string | null;
}

interface DemoSimulatorContextValue {
  demo: DemoSimulatorState;
  isDemoActive: boolean;
  isPublicDemoMode: boolean;
  publicDemoBannerDismissed: boolean;
  dismissPublicDemoBanner: () => void;
  activateDemoScenario: (scenario: DemoScenarioId) => void;
  exitDemoMode: () => void;
}

const DEMO_STORAGE_KEY = "marutham_admin_demo_sim_v1";

export const DEMO_SCENARIO_LABELS: Record<
  DemoScenarioId,
  { title: string; route: string; summary: string }
> = {
  offline_field: {
    title: "Offline Field Mode",
    route: "/crop-doctor",
    summary: "Simulates low-connectivity field work with IndexedDB guide cache & queued crop scan upload.",
  },
  nearby_outbreak: {
    title: "Nearby Pest Outbreak Alert (10 km)",
    route: "/crop-doctor",
    summary: "Simulates anonymized cluster alerts for Fall Armyworm & Rice Blast within a 10 km grid cell.",
  },
  extreme_weather: {
    title: "Extreme Weather & Irrigation Risk Alert",
    route: "/weather",
    summary: "Simulates high-precipitation / heat anomaly advisory linked to Smart Weather & field drainage.",
  },
  soil_card_ocr: {
    title: "Soil Health Card OCR Extraction",
    route: "/soil-health",
    summary: "Populates a sample synthetic Soil Health Card extraction for verification without live camera capture.",
  },
  ndvi_farm_map: {
    title: "NDVI Satellite Farm Boundary View",
    route: "/farm-map",
    summary: "Loads a sample 2.4-acre polygon with synthetic vegetation stress bands clearly marked as DEMO.",
  },
  mandi_calculator: {
    title: "Mandi Net Realization Calculator",
    route: "/mandi-prices",
    summary: "Pre-fills sample quintal quantity and transport expenses across 3 regional mandis.",
  },
  scheme_matching: {
    title: "Scheme & Finance Eligibility Match",
    route: "/schemes",
    summary: "Highlights sample matched central & state schemes for a 2.5-acre marginal farmer profile.",
  },
};

const DemoSimulatorContext = createContext<DemoSimulatorContextValue | undefined>(undefined);

export function DemoSimulatorProvider({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const isAdmin = user?.role === "admin" || user?.role === "super_admin";
  const isPublicDemoMode = !loading && !user;
  const [publicDemoBannerDismissed, setPublicDemoBannerDismissed] = useState(false);

  const [demo, setDemo] = useState<DemoSimulatorState>(() => {
    try {
      const raw = sessionStorage.getItem(DEMO_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DemoSimulatorState;
        if (parsed?.active && parsed?.scenario) return parsed;
      }
    } catch {
      // ignore storage failure
    }
    return { active: false, scenario: null, startedAt: null };
  });

  // Never allow demo simulator state to persist if signed-in user is NOT an admin
  useEffect(() => {
    if (!isAdmin && demo.active) {
      setDemo({ active: false, scenario: null, startedAt: null });
      try {
        sessionStorage.removeItem(DEMO_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
  }, [isAdmin, demo.active]);

  const activateDemoScenario = useCallback(
    (scenario: DemoScenarioId) => {
      if (!isAdmin) return;
      const next: DemoSimulatorState = {
        active: true,
        scenario,
        startedAt: new Date().toISOString(),
      };
      setDemo(next);
      try {
        sessionStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
    },
    [isAdmin]
  );

  const exitDemoMode = useCallback(() => {
    const reset: DemoSimulatorState = { active: false, scenario: null, startedAt: null };
    setDemo(reset);
    try {
      sessionStorage.removeItem(DEMO_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const dismissPublicDemoBanner = useCallback(() => {
    setPublicDemoBannerDismissed(true);
  }, []);

  const isDemoActive = Boolean(isAdmin && demo.active && demo.scenario);

  return (
    <DemoSimulatorContext.Provider
      value={{
        demo: isDemoActive ? demo : { active: false, scenario: null, startedAt: null },
        isDemoActive,
        isPublicDemoMode,
        publicDemoBannerDismissed,
        dismissPublicDemoBanner,
        activateDemoScenario,
        exitDemoMode,
      }}
    >
      {children}
    </DemoSimulatorContext.Provider>
  );
}

export function useDemoSimulator() {
  const ctx = useContext(DemoSimulatorContext);
  if (!ctx) {
    throw new Error("useDemoSimulator must be used inside DemoSimulatorProvider");
  }
  return ctx;
}
