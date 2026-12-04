/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AdminRouteGuard } from "./components/AdminRouteGuard";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { FarmerRouteGuard } from "./components/FarmerRouteGuard";
import { Footer } from "./components/Footer";
import { LoadingScreen } from "./components/LoadingScreen";
import { TopNav } from "./components/TopNav";
import { AuthProvider } from "./context/AuthContext";
import { AdminDashboardPage } from "./pages/admin/AdminDashboardPage";
import { AdminLoginPage } from "./pages/admin/AdminLoginPage";
import { CommunityPage } from "./pages/farmer/CommunityPage";
import { CropCalendarPage } from "./pages/farmer/CropCalendarPage";
import { CropDoctorPage } from "./pages/farmer/CropDoctorPage";
import { CropInsurancePage } from "./pages/farmer/CropInsurancePage";
import { CropLibraryPage } from "./pages/farmer/CropLibraryPage";
import { ExpenseTrackerPage } from "./pages/farmer/ExpenseTrackerPage";
import { ExpertConnectPage } from "./pages/farmer/ExpertConnectPage";
import { FarmerAuthPage } from "./pages/farmer/FarmerAuthPage";
import { FertilizerCalculatorPage } from "./pages/farmer/FertilizerCalculatorPage";
import { LivestockPage } from "./pages/farmer/LivestockPage";
import { MachineryRentalPage } from "./pages/farmer/MachineryRentalPage";
import { MandiPricePage } from "./pages/farmer/MandiPricePage";
import { MarketplacePage } from "./pages/farmer/MarketplacePage";
import { MaruthamAssistantPage } from "./pages/farmer/MaruthamAssistantPage";
import { MyFarmPage } from "./pages/farmer/MyFarmPage";
import { PestLibraryPage } from "./pages/farmer/PestLibraryPage";
import { PostHarvestPage } from "./pages/farmer/PostHarvestPage";
import { SchemeDiscoveryPage } from "./pages/farmer/SchemeDiscoveryPage";
import { SmartIrrigationPage } from "./pages/farmer/SmartIrrigationPage";
import { SmartWeatherPage } from "./pages/farmer/SmartWeatherPage";
import { SoilHealthPage } from "./pages/farmer/SoilHealthPage";
import { HomePage } from "./pages/HomePage";

const SPLASH_SESSION_KEY = "marutham_splash_unlocked";

function AppShell() {
  const location = useLocation();
  const isAdminRoute = location.pathname.startsWith("/console") || location.pathname.startsWith("/admin");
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
      {showSplash && (
        <LoadingScreen
          key={splashKey}
          onComplete={handleIntroComplete}
          contextLabel={isAdminRoute ? "admin" : "homepage"}
        />
      )}

      <div className="min-h-screen flex flex-col bg-[#f5f9f6] text-[#0f172a]">
        {!isAdminRoute && <TopNav />}
        <main className="flex-1">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/crop-doctor" element={<CropDoctorPage />} />
            <Route path="/weather" element={<SmartWeatherPage />} />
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
            <Route path="/ai-assistant" element={<MaruthamAssistantPage />} />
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
              path="/crop-insurance"
              element={
                <FarmerRouteGuard>
                  <CropInsurancePage />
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
            <Route path="/reset-password" element={<FarmerAuthPage initialMode="reset" />} />
            <Route path="/farmer-auth" element={<FarmerAuthPage />} />

            <Route path="/console/login" element={<AdminLoginPage />} />
            <Route
              path="/console/dashboard"
              element={
                <AdminRouteGuard>
                  <AdminDashboardPage onReplaySplash={triggerReplaySplash} />
                </AdminRouteGuard>
              }
            />
            <Route path="/admin/login" element={<Navigate to="/console/login" replace />} />
            <Route path="/admin/dashboard" element={<Navigate to="/console/dashboard" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
        {!isAdminRoute && <Footer />}
      </div>
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <AppShell />
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
