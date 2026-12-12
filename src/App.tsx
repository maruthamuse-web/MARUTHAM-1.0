/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { lazy, Suspense, useCallback, useEffect, useState, type ComponentType } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AdminRouteGuard } from "./components/AdminRouteGuard";
import { AdminMfaGate } from "./components/admin/AdminMfaGate";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { FarmerRouteGuard } from "./components/FarmerRouteGuard";
import { Footer } from "./components/Footer";
import { LoadingScreen } from "./components/LoadingScreen";
import { TopNav } from "./components/TopNav";
import { DemoModeBanner } from "./components/DemoModeBanner";
import { FarmerBottomNav } from "./components/FarmerBottomNav";
import { OfflineIndicator } from "./components/OfflineIndicator";
import { VersionUpdateBanner } from "./components/VersionUpdateBanner";
import { AuthProvider } from "./context/AuthContext";
import { DemoSimulatorProvider } from "./context/DemoSimulatorContext";
import { LanguageProvider, useLanguage } from "./context/LanguageContext";
import { HomePage } from "./pages/HomePage";
import { MaruthamAutoRepairService } from "./services/MaruthamAutoRepairService";

const CHUNK_RETRY_KEY = "marutham_chunk_retry_at";

function lazyWithRetry<T extends ComponentType<any>>(
  loader: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      return await loader();
    } catch (err) {
      if (typeof window !== "undefined") {
        let lastRetry = 0;
        try {
          lastRetry = Number(sessionStorage.getItem(CHUNK_RETRY_KEY) || "0");
        } catch {
          // ignore storage access issues
        }
        const now = Date.now();
        if (now - lastRetry > 15_000) {
          try {
            sessionStorage.setItem(CHUNK_RETRY_KEY, String(now));
          } catch {
            // ignore
          }
          window.location.reload();
        }
      }
      throw err;
    }
  });
}

// Lazy-loaded feature & admin routes so initial homepage load stays fast on mobile & shared links
const AdminDashboardPage = lazyWithRetry(() =>
  import("./pages/admin/AdminDashboardPage").then((m) => ({ default: m.AdminDashboardPage }))
);
const AdminLoginPage = lazyWithRetry(() =>
  import("./pages/admin/AdminLoginPage").then((m) => ({ default: m.AdminLoginPage }))
);
const CommunityPage = lazyWithRetry(() =>
  import("./pages/farmer/CommunityPage").then((m) => ({ default: m.CommunityPage }))
);
const CropCalendarPage = lazyWithRetry(() =>
  import("./pages/farmer/CropCalendarPage").then((m) => ({ default: m.CropCalendarPage }))
);
const CropDoctorPage = lazyWithRetry(() =>
  import("./pages/farmer/CropDoctorPage").then((m) => ({ default: m.CropDoctorPage }))
);
const CropLibraryPage = lazyWithRetry(() =>
  import("./pages/farmer/CropLibraryPage").then((m) => ({ default: m.CropLibraryPage }))
);
const ExpenseTrackerPage = lazyWithRetry(() =>
  import("./pages/farmer/ExpenseTrackerPage").then((m) => ({ default: m.ExpenseTrackerPage }))
);
const ExpertConnectPage = lazyWithRetry(() =>
  import("./pages/farmer/ExpertConnectPage").then((m) => ({ default: m.ExpertConnectPage }))
);
const FarmerAuthPage = lazyWithRetry(() =>
  import("./pages/farmer/FarmerAuthPage").then((m) => ({ default: m.FarmerAuthPage }))
);
const FertilizerCalculatorPage = lazyWithRetry(() =>
  import("./pages/farmer/FertilizerCalculatorPage").then((m) => ({
    default: m.FertilizerCalculatorPage,
  }))
);
const LivestockPage = lazyWithRetry(() =>
  import("./pages/farmer/LivestockPage").then((m) => ({ default: m.LivestockPage }))
);
const MachineryRentalPage = lazyWithRetry(() =>
  import("./pages/farmer/MachineryRentalPage").then((m) => ({ default: m.MachineryRentalPage }))
);
const MandiPricePage = lazyWithRetry(() =>
  import("./pages/farmer/MandiPricePage").then((m) => ({ default: m.MandiPricePage }))
);
const MarketplacePage = lazyWithRetry(() =>
  import("./pages/farmer/MarketplacePage").then((m) => ({ default: m.MarketplacePage }))
);
const MaruthamAssistantPage = lazyWithRetry(() =>
  import("./pages/farmer/MaruthamAssistantPage").then((m) => ({ default: m.MaruthamAssistantPage }))
);
const MyFarmPage = lazyWithRetry(() =>
  import("./pages/farmer/MyFarmPage").then((m) => ({ default: m.MyFarmPage }))
);
const NotificationsPage = lazyWithRetry(() =>
  import("./pages/farmer/NotificationsPage").then((m) => ({ default: m.NotificationsPage }))
);
const PestLibraryPage = lazyWithRetry(() =>
  import("./pages/farmer/PestLibraryPage").then((m) => ({ default: m.PestLibraryPage }))
);
const PostHarvestPage = lazyWithRetry(() =>
  import("./pages/farmer/PostHarvestPage").then((m) => ({ default: m.PostHarvestPage }))
);
const SchemeDiscoveryPage = lazyWithRetry(() =>
  import("./pages/farmer/SchemeDiscoveryPage").then((m) => ({ default: m.SchemeDiscoveryPage }))
);
const SmartIrrigationPage = lazyWithRetry(() =>
  import("./pages/farmer/SmartIrrigationPage").then((m) => ({ default: m.SmartIrrigationPage }))
);
const SmartWeatherPage = lazyWithRetry(() =>
  import("./pages/farmer/SmartWeatherPage").then((m) => ({ default: m.SmartWeatherPage }))
);
const SmartFarmMapPage = lazyWithRetry(() =>
  import("./pages/farmer/SmartFarmMapPage").then((m) => ({ default: m.SmartFarmMapPage }))
);
const SmartDataBotPage = lazyWithRetry(() =>
  import("./pages/farmer/SmartDataBotPage").then((m) => ({ default: m.SmartDataBotPage }))
);
const SoilHealthPage = lazyWithRetry(() =>
  import("./pages/farmer/SoilHealthPage").then((m) => ({ default: m.SoilHealthPage }))
);

const SPLASH_SESSION_KEY = "marutham_splash_unlocked";

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function RouteFallback() {
  const { t } = useLanguage();
  return (
    <div className="max-w-5xl mx-auto px-4 py-12 flex items-center justify-center">
      <div className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-[#DCE8DC] bg-white text-xs font-semibold text-[#14532D] shadow-sm">
        <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A] animate-pulse" />
        <span>{t("common.loading")}</span>
      </div>
    </div>
  );
}

function AppShell() {
  const location = useLocation();
  const isAdminRoute = location.pathname.startsWith("/console") || location.pathname.startsWith("/admin");
  const isAssistantRoute = location.pathname === "/ai-assistant";
  const [showSplash, setShowSplash] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(SPLASH_SESSION_KEY) !== "1";
    } catch {
      return true;
    }
  });
  const [splashKey, setSplashKey] = useState(0);

  const handleIntroComplete = useCallback(() => {
    try {
      sessionStorage.setItem(SPLASH_SESSION_KEY, "1");
    } catch {
      // ignore storage quota
    }
    setShowSplash(false);
  }, []);

  const triggerReplaySplash = useCallback(() => {
    setSplashKey((k) => k + 1);
    setShowSplash(true);
  }, []);

  useEffect(() => {
    const onReplayEvent = () => triggerReplaySplash();
    window.addEventListener("marutham:replay-splash", onReplayEvent);
    return () => window.removeEventListener("marutham:replay-splash", onReplayEvent);
  }, [triggerReplaySplash]);

  return (
    <>
      <ScrollToTop />
      <OfflineIndicator />
      <VersionUpdateBanner />
      {showSplash && (
        <LoadingScreen
          key={splashKey}
          onComplete={handleIntroComplete}
          contextLabel={isAdminRoute ? "admin" : "homepage"}
        />
      )}

      <div className="min-h-screen flex flex-col bg-[#f5f9f6] text-[#0f172a]">
        <DemoModeBanner />
        {!isAdminRoute && <TopNav />}
        <main className={`flex-1 ${!isAdminRoute && !isAssistantRoute ? "pb-16 md:pb-0" : ""}`}>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/crop-doctor" element={<CropDoctorPage />} />
              <Route path="/weather" element={<SmartWeatherPage />} />
              <Route path="/farm-map" element={<SmartFarmMapPage />} />
              <Route path="/schemes" element={<SchemeDiscoveryPage />} />
              <Route path="/marketplace" element={<MarketplacePage />} />
              <Route path="/crop-calendar" element={<CropCalendarPage />} />
              <Route path="/soil-health" element={<SoilHealthPage />} />
              <Route path="/fertilizer-calculator" element={<FertilizerCalculatorPage />} />
              <Route path="/mandi-prices" element={<MandiPricePage />} />
              <Route path="/smart-irrigation" element={<SmartIrrigationPage />} />
              <Route
                path="/my-farm"
                element={
                  <FarmerRouteGuard>
                    <MyFarmPage />
                  </FarmerRouteGuard>
                }
              />
              <Route
                path="/notifications"
                element={
                  <FarmerRouteGuard>
                    <NotificationsPage />
                  </FarmerRouteGuard>
                }
              />
              <Route path="/ai-assistant" element={<MaruthamAssistantPage />} />
              <Route path="/smart-data-bot" element={<SmartDataBotPage />} />
              <Route path="/community" element={<CommunityPage />} />
              <Route path="/crop-library" element={<CropLibraryPage />} />
              <Route path="/pest-library" element={<PestLibraryPage />} />
              <Route path="/expert-connect" element={<ExpertConnectPage />} />
              <Route
                path="/expense-tracker"
                element={
                  <FarmerRouteGuard>
                    <ExpenseTrackerPage />
                  </FarmerRouteGuard>
                }
              />
              <Route path="/machinery" element={<MachineryRentalPage />} />
              <Route
                path="/livestock"
                element={
                  <FarmerRouteGuard>
                    <LivestockPage />
                  </FarmerRouteGuard>
                }
              />
              <Route
                path="/post-harvest"
                element={
                  <FarmerRouteGuard>
                    <PostHarvestPage />
                  </FarmerRouteGuard>
                }
              />
              <Route path="/sign-in" element={<FarmerAuthPage initialMode="signin" />} />
              <Route path="/sign-up" element={<FarmerAuthPage initialMode="signup" />} />
              <Route path="/forgot-password" element={<FarmerAuthPage initialMode="forgot" />} />
              <Route path="/reset-password" element={<FarmerAuthPage initialMode="forgot" />} />
              <Route path="/farmer-auth" element={<FarmerAuthPage />} />

              <Route path="/console/login" element={<AdminLoginPage />} />
              <Route
                path="/console/dashboard"
                element={
                  <AdminRouteGuard>
                    <AdminMfaGate>
                      <AdminDashboardPage onReplaySplash={triggerReplaySplash} />
                    </AdminMfaGate>
                  </AdminRouteGuard>
                }
              />
              <Route path="/admin/login" element={<Navigate to="/console/login" replace />} />
              <Route path="/admin/dashboard" element={<Navigate to="/console/dashboard" replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
        {!isAdminRoute && !isAssistantRoute && <Footer />}
        {!isAdminRoute && !isAssistantRoute && <FarmerBottomNav />}
      </div>
    </>
  );
}

export default function App() {
  useEffect(() => {
    MaruthamAutoRepairService.initGlobalCapture();
  }, []);

  const routerBase = (import.meta.env.BASE_URL || "/").replace(/\/+$/, "") || "/";
  return (
    <ErrorBoundary>
      <AuthProvider>
        <LanguageProvider>
          <DemoSimulatorProvider>
            <BrowserRouter basename={routerBase}>
              <AppShell />
            </BrowserRouter>
          </DemoSimulatorProvider>
        </LanguageProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
