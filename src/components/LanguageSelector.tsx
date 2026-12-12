import { Globe } from "lucide-react";
import { useLanguage } from "../context/LanguageContext";

interface LanguageSelectorProps {
  variant?: "compact" | "pill" | "full";
  className?: string;
}

export function LanguageSelector({ variant = "compact", className = "" }: LanguageSelectorProps) {
  const { language, availableLanguages, setLanguage, t } = useLanguage();

  if (variant === "full") {
    return (
      <div className={`w-full ${className}`}>
        <label className="block text-xs font-semibold text-[#14532D] mb-1.5">
          {t("common.selectLanguage")}
        </label>
        <div className="relative">
          <Globe className="w-4 h-4 text-[#16A34A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <select
            aria-label={t("common.selectLanguage")}
            value={language}
            onChange={(e) => void setLanguage(e.target.value)}
            className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-lg border border-[#CBD8CB] bg-white text-sm font-medium text-[#0F1F14] focus:outline-none focus:ring-2 focus:ring-[#16A34A]/30 focus:border-[#16A34A]"
          >
            {availableLanguages.map((item) => (
              <option key={item.value} value={item.value}>
                {item.nativeLabel}
              </option>
            ))}
          </select>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`inline-flex items-center gap-1.5 rounded-lg border border-[#DCE8DC] bg-[#FAFDFA] hover:bg-[#EAF5EC] px-2 sm:px-2.5 h-10 transition-colors shrink-0 ${className}`}
    >
      <Globe className="w-4 h-4 text-[#16A34A] shrink-0" aria-hidden="true" />
      <select
        aria-label={t("common.selectLanguage")}
        title={t("common.selectLanguage")}
        value={language}
        onChange={(e) => void setLanguage(e.target.value)}
        className="bg-transparent text-xs font-semibold text-[#14532D] focus:outline-none cursor-pointer pr-1 max-w-[116px] sm:max-w-[140px] truncate"
      >
        {availableLanguages.map((item) => (
          <option key={item.value} value={item.value} className="text-[#0F1F14] bg-white">
            {item.nativeLabel}
          </option>
        ))}
      </select>
    </div>
  );
}
