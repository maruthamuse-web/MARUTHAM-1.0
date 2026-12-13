import {
  Bell,
  Bot,
  BookOpen,
  CalendarDays,
  CloudSun,
  Compass,
  Home,
  Landmark,
  Layers,
  Menu,
  ShieldCheck,
  ShoppingBasket,
  Stethoscope,
  Tractor,
  TrendingUp,
  X,
} from "lucide-react";
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import { PWAInstallButton } from "./PWAInstallButton";

export function FarmerBottomNav() {
  const location = useLocation();
  const { user } = useAuth();
  const { t } = useLanguage();
  const [moreOpen, setMoreOpen] = useState(false);

  const isAdmin = user?.role === "admin" || user?.role === "super_admin";

  const moreModules = [
    ...(isAdmin
      ? [{ label: "Admin Dashboard", to: "/console/dashboard", icon: ShieldCheck }]
      : []),
    { label: t("nav.notifications"), to: "/notifications", icon: Bell },
    { label: t("nav.smartDataBot"), to: "/smart-data-bot", icon: Bot },
    { label: t("nav.satelliteMap"), to: "/farm-map", icon: Compass },
    { label: t("nav.soilHealth"), to: "/soil-health", icon: Layers },
    { label: t("nav.weather"), to: "/weather", icon: CloudSun },
    { label: t("nav.mandiPrices"), to: "/mandi-prices", icon: TrendingUp },
    { label: t("nav.schemes"), to: "/schemes", icon: Landmark },
    { label: t("nav.aiAssistant"), to: "/ai-assistant", icon: Bot },
    { label: t("nav.myFarm"), to: "/my-farm", icon: Tractor },
    { label: t("nav.cropLibrary"), to: "/crop-library", icon: BookOpen },
  ];

  const primaryTabs = [
    { label: t("nav.home"), to: "/", icon: Home },
    { label: t("nav.doctor"), to: "/crop-doctor", icon: Stethoscope },
    { label: t("nav.calendar"), to: "/crop-calendar", icon: CalendarDays },
    { label: t("nav.market"), to: "/marketplace", icon: ShoppingBasket },
  ];

  const isMoreActive = moreModules.some((m) => location.pathname === m.to);

  return (
    <>
      {moreOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/40 flex items-end"
          role="dialog"
          aria-modal="true"
          aria-label={t("nav.allFarmTools")}
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-2xl border-t border-[#DCE8DC] p-4 pb-6 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#EEF4EE] pb-2.5">
              <p className="font-display font-bold text-sm text-[#14532D]">
                {t("nav.allFarmTools")}
              </p>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label={t("common.close")}
                className="p-2 rounded-lg text-[#4B5E50] hover:bg-[#F4F9F4] min-h-[40px] min-w-[40px] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {moreModules.map((item) => {
                const Icon = item.icon;
                const active = location.pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMoreOpen(false)}
                    className={`flex flex-col items-center justify-center gap-1.5 p-2.5 rounded-xl border text-center min-h-[72px] transition-colors ${
                      active
                        ? "border-[#14532D] bg-[#F0FDF4] text-[#14532D]"
                        : "border-[#E2ECE2] bg-[#FAFDFA] text-[#334438] hover:bg-[#F0FDF4]"
                    }`}
                  >
                    <Icon className="w-5 h-5 text-[#16A34A] shrink-0" />
                    <span className="text-[11px] font-semibold leading-tight line-clamp-2">
                      {item.label}
                    </span>
                  </Link>
                );
              })}
            </div>

            <div className="pt-1">
              <PWAInstallButton variant="card" />
            </div>
          </div>
        </div>
      )}

      <nav
        aria-label="Mobile quick navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#DCE8DC] min-h-12 py-0.5 pb-[env(safe-area-inset-bottom)] px-2 flex items-center justify-around"
      >
        {primaryTabs.map((tab) => {
          const Icon = tab.icon;
          const active = location.pathname === tab.to;
          return (
            <Link
              key={tab.to}
              to={tab.to}
              onClick={() => setMoreOpen(false)}
              className={`flex flex-col items-center justify-center gap-0.5 min-w-[56px] min-h-[44px] rounded-lg px-2 transition-colors ${
                active ? "text-[#14532D] font-bold" : "text-[#5E7263] hover:text-[#14532D]"
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] leading-none truncate max-w-[68px]">{tab.label}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          aria-expanded={moreOpen}
          className={`flex flex-col items-center justify-center gap-0.5 min-w-[56px] min-h-[44px] rounded-lg px-2 transition-colors ${
            moreOpen || isMoreActive
              ? "text-[#14532D] font-bold"
              : "text-[#5E7263] hover:text-[#14532D]"
          }`}
        >
          <Menu className="w-5 h-5" />
          <span className="text-[10px] leading-none truncate max-w-[68px]">{t("nav.more")}</span>
        </button>
      </nav>
    </>
  );
}
