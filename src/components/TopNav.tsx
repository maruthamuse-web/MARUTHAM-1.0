import { Bell, LogOut, Menu, ShieldCheck, Sprout, X } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import { LanguageSelector } from "./LanguageSelector";
import { NotificationBell } from "./NotificationBell";
import { PWAInstallButton } from "./PWAInstallButton";

export function TopNav() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { t } = useLanguage();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isAdmin = user?.role === "admin" || user?.role === "super_admin";

  const navLinks = [
    { label: t("nav.home"), to: "/" },
    { label: t("nav.cropDoctor"), to: "/crop-doctor" },
    { label: t("nav.schemes"), to: "/schemes" },
    { label: t("nav.marketplace"), to: "/marketplace" },
    { label: t("nav.aiAssistant"), to: "/ai-assistant" },
    ...(isAdmin ? [{ label: "Admin Dashboard", to: "/console/dashboard" }] : []),
  ];

  const handleSignOut = async () => {
    setMobileOpen(false);
    await logout();
    navigate("/sign-in", { replace: true });
  };

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#E0EBE0]">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-2 sm:gap-4">
        {/* Brand wordmark */}
        <Link
          to="/"
          className="flex items-center gap-2 text-lg sm:text-xl font-display font-bold tracking-tight text-[#14532D] whitespace-nowrap shrink-0"
        >
          <Sprout className="w-5 h-5 sm:w-6 sm:h-6 text-[#16A34A]" aria-hidden="true" />
          <span>MARUTHAM</span>
        </Link>

        {/* Primary nav links */}
        <nav
          className="hidden lg:flex items-center gap-4 xl:gap-5 text-sm font-medium text-[#374B3C] min-w-0 overflow-x-auto no-scrollbar"
          aria-label="Primary navigation"
        >
          {navLinks.map((link) => {
            const active = location.pathname === link.to;
            return (
              <Link
                key={link.to}
                to={link.to}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                  active
                    ? "text-[#14532D] border-[#16A34A] font-semibold"
                    : "border-transparent hover:text-[#14532D] hover:border-[#86EFAC]"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        {/* Unified Action Zone (Global Language Selector + NotificationBell + Desktop Auth + Mobile Drawer Trigger) */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="hidden sm:inline-flex">
            <LanguageSelector variant="compact" />
          </div>
          <div className="hidden md:inline-flex">
            <PWAInstallButton variant="compact" />
          </div>
          <NotificationBell />
          <div className="hidden md:flex items-center gap-2">
            {user ? (
              <>
                {isAdmin ? (
                  <>
                    <Link
                      to="/console/dashboard"
                      className="px-3.5 py-2 rounded-lg bg-[#14532D] hover:bg-[#166534] text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[40px] flex items-center gap-1.5 shadow-sm"
                    >
                      <ShieldCheck className="w-4 h-4 text-[#86EFAC] shrink-0" />
                      <span>Admin Dashboard</span>
                    </Link>
                    <Link
                      to="/my-farm"
                      className="px-3 py-2 rounded-lg border border-[#CBD8CB] hover:bg-[#EFF7F0] text-[#14532D] text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 min-h-[40px] flex items-center"
                    >
                      {t("nav.myFarm")}
                    </Link>
                  </>
                ) : (
                  <Link
                    to="/my-farm"
                    className="px-3.5 py-2 rounded-lg bg-[#14532D] hover:bg-[#166534] text-white text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 min-h-[40px] flex items-center"
                  >
                    {t("nav.myFarm")}
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#CBD8CB] hover:bg-[#FEF2F2] hover:border-[#FECACA] text-[#374B3C] hover:text-[#991B1B] text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
                >
                  <LogOut className="w-4 h-4 shrink-0" />
                  <span>{t("nav.signOut")}</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/sign-in"
                  className="px-3 py-2 rounded-lg border border-[#CBD8CB] hover:bg-[#EFF7F0] text-[#14532D] text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 min-h-[40px] flex items-center"
                >
                  {t("nav.signIn")}
                </Link>
                <Link
                  to="/sign-up"
                  className="px-3.5 py-2 rounded-lg bg-[#14532D] hover:bg-[#166534] text-white text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 min-h-[40px] flex items-center"
                >
                  {t("nav.signUp")}
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#14532D] hover:bg-[#EFF7F0]"
            aria-label={mobileOpen ? t("common.close") : t("common.open")}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>
      </div>

      {/* Mobile & Tablet Drawer */}
      {mobileOpen && (
        <div className="lg:hidden border-t border-[#E0EBE0] bg-white px-4 py-4 space-y-3 max-h-[82vh] overflow-y-auto">
          <LanguageSelector variant="full" />

          <div className="space-y-1">
            {navLinks.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                onClick={() => setMobileOpen(false)}
                className="block px-3 py-2.5 rounded-lg text-base font-medium text-[#14532D] hover:bg-[#EFF7F0]"
              >
                {link.label}
              </Link>
            ))}
          </div>

          <div className="pt-2 border-t border-[#EEF4EE] grid grid-cols-2 gap-1.5">
            {[
              { label: t("nav.notifications"), to: "/notifications" },
              { label: t("nav.myFarm"), to: "/my-farm" },
              { label: t("nav.smartDataBot"), to: "/smart-data-bot" },
              { label: t("nav.satelliteMap"), to: "/farm-map" },
              { label: t("nav.community"), to: "/community" },
              { label: t("nav.machinery"), to: "/machinery" },
              { label: t("nav.livestock"), to: "/livestock" },
              { label: t("nav.postHarvest"), to: "/post-harvest" },
            ].map((extra) => (
              <Link
                key={extra.to}
                to={extra.to}
                onClick={() => setMobileOpen(false)}
                className="px-3 py-2 rounded-lg text-xs font-medium text-[#374B3C] hover:bg-[#EFF7F0] flex items-center gap-1.5"
              >
                {extra.to === "/notifications" && <Bell className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />}
                <span className="truncate">{extra.label}</span>
              </Link>
            ))}
          </div>

          <div className="pt-2 border-t border-[#E0EBE0] flex flex-col gap-2">
            {user ? (
              <>
                {isAdmin ? (
                  <>
                    <Link
                      to="/console/dashboard"
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center justify-center gap-2 px-3 py-3 rounded-lg text-center font-semibold bg-[#14532D] text-white"
                    >
                      <ShieldCheck className="w-4 h-4 text-[#86EFAC] shrink-0" />
                      <span>Admin Dashboard</span>
                    </Link>
                    <Link
                      to="/my-farm"
                      onClick={() => setMobileOpen(false)}
                      className="block px-3 py-2.5 rounded-lg text-center font-medium border border-[#CBD8CB] text-[#14532D]"
                    >
                      {`${t("nav.myFarm")} (${user.fullName})`}
                    </Link>
                  </>
                ) : (
                  <Link
                    to="/my-farm"
                    onClick={() => setMobileOpen(false)}
                    className="block px-3 py-3 rounded-lg text-center font-medium bg-[#14532D] text-white"
                  >
                    {`${t("nav.myFarm")} (${user.fullName})`}
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="block px-3 py-2.5 rounded-lg text-center text-sm font-medium border border-[#FECACA] text-[#991B1B]"
                >
                  {t("nav.signOut")}
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/sign-in"
                  onClick={() => setMobileOpen(false)}
                  className="block px-3 py-2.5 rounded-lg text-center font-medium border border-[#CBD8CB] text-[#14532D]"
                >
                  {t("nav.signIn")}
                </Link>
                <Link
                  to="/sign-up"
                  onClick={() => setMobileOpen(false)}
                  className="block px-3 py-3 rounded-lg text-center font-medium bg-[#14532D] text-white"
                >
                  {t("nav.signUp")}
                </Link>
              </>
            )}
            <div className="pt-1 flex justify-center">
              <PWAInstallButton variant="compact" />
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
