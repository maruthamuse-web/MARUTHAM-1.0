import { Sprout } from "lucide-react";
import { Link } from "react-router-dom";
import { useLanguage } from "../context/LanguageContext";
import { PWAInstallButton } from "./PWAInstallButton";

export function Footer() {
  const { t } = useLanguage();
  return (
    <footer className="bg-white border-t border-[#E0EBE0] mt-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 text-[#14532D] font-display font-bold text-lg">
              <Sprout className="w-5 h-5 text-[#16A34A]" aria-hidden="true" />
              <span>MARUTHAM</span>
            </div>
            <p className="text-sm text-[#4B5E50] mt-1 max-w-md">{t("nav.footerDesc")}</p>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#374B3C]">
            <Link to="/crop-doctor" className="hover:text-[#14532D] whitespace-nowrap">
              {t("cropDoctor.title")}
            </Link>
            <Link to="/weather" className="hover:text-[#14532D] whitespace-nowrap">
              {t("nav.weather")}
            </Link>
            <Link to="/schemes" className="hover:text-[#14532D] whitespace-nowrap">
              {t("nav.schemes")}
            </Link>
            <Link to="/mandi-prices" className="hover:text-[#14532D] whitespace-nowrap">
              {t("nav.mandiPrices")}
            </Link>
            <Link to="/machinery" className="hover:text-[#14532D] whitespace-nowrap">
              {t("nav.machinery")}
            </Link>
            <Link to="/livestock" className="hover:text-[#14532D] whitespace-nowrap">
              {t("nav.livestock")}
            </Link>
            <Link to="/post-harvest" className="hover:text-[#14532D] whitespace-nowrap">
              {t("nav.postHarvest")}
            </Link>
            <Link to="/community" className="hover:text-[#14532D] whitespace-nowrap">
              {t("nav.community")}
            </Link>
            <Link to="/console/login" className="hover:text-[#14532D] text-[#5E7263] whitespace-nowrap">
              Admin Portal
            </Link>
          </div>
        </div>

        <div className="mt-8 pt-6 border-t border-[#EEF4EE] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-[#5E7263]">
          <span>
            © {new Date().getFullYear()} {t("nav.footerCopyright")}
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <span>{t("nav.footerTagline")}</span>
            <PWAInstallButton variant="footer" />
          </div>
        </div>
      </div>
    </footer>
  );
}
