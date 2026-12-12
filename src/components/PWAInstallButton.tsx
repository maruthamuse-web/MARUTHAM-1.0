import { CheckCircle2, Download, Share, Smartphone, X } from "lucide-react";
import React, { useState } from "react";
import { useLanguage } from "../context/LanguageContext";
import { usePWAInstall } from "../hooks/usePWAInstall";

interface PWAInstallButtonProps {
  variant?: "compact" | "hero" | "card" | "footer";
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = "compact" }) => {
  const { t } = useLanguage();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    if (variant === "card") {
      return (
        <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-[#14532D]">
          <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" aria-hidden="true" />
          <span>{t("common.appInstalled")}</span>
        </div>
      );
    }
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
      return;
    }
    setShowGuide(true);
  };

  if (variant === "card") {
    return (
      <>
        <div className="rounded-2xl border border-[#BBF7D0] bg-[#F4FBF5] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#14532D] text-white flex items-center justify-center shrink-0">
              {isIOS ? <Smartphone className="w-4 h-4" /> : <Download className="w-4 h-4" />}
            </div>
            <div>
              <p className="text-sm font-bold text-[#0F1F14]">{t("common.installApp")}</p>
              <p className="text-xs text-[#4B5E50] mt-0.5">
                {isIOS
                  ? "Add MARUTHAM to your iPhone or iPad Home Screen for fast standalone access."
                  : "Install MARUTHAM on your home screen or desktop for faster launch and offline shell support."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClick}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#14532D] hover:bg-[#166534] px-4 py-2.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 min-h-[42px]"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>{t("common.installApp")}</span>
          </button>
        </div>
        {showGuide && <InstallGuideModal isIOS={isIOS} onClose={() => setShowGuide(false)} />}
      </>
    );
  }

  const buttonClassName =
    variant === "hero"
      ? "inline-flex items-center gap-2 rounded-xl border border-[#86EFAC] bg-[#F0FDF4] hover:bg-[#DCFCE7] px-5 py-3.5 text-sm sm:text-base font-semibold text-[#14532D] transition-colors whitespace-nowrap shrink-0 min-h-[48px]"
      : variant === "footer"
      ? "inline-flex items-center gap-2 rounded-lg bg-[#14532D] hover:bg-[#166534] px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
      : "inline-flex items-center gap-1.5 rounded-lg bg-[#EFF7F0] hover:bg-[#DCFCE7] border border-[#BBF7D0] px-3 py-2 text-xs font-semibold text-[#14532D] transition-colors whitespace-nowrap shrink-0 min-h-[40px]";

  return (
    <>
      <button type="button" onClick={handleClick} className={buttonClassName}>
        {isIOS ? (
          <Smartphone className="w-4 h-4 shrink-0" aria-hidden="true" />
        ) : (
          <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
        )}
        <span>{t("common.installApp")}</span>
      </button>

      {showGuide && <InstallGuideModal isIOS={isIOS} onClose={() => setShowGuide(false)} />}
    </>
  );
};

function InstallGuideModal({ isIOS, onClose }: { isIOS: boolean; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Install Marutham App Instructions"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white border border-[#E0EBE0] p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-bold text-[#0F1F14]">
            {isIOS ? "Install MARUTHAM on iPhone / iPad" : "Install MARUTHAM App"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install instructions"
            className="p-1.5 rounded-lg text-[#5E7263] hover:bg-[#F3F8F4]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isIOS ? (
          <ol className="mt-3 space-y-2.5 text-sm text-[#374B3C] list-decimal pl-5">
            <li>
              Tap the{" "}
              <span className="inline-flex items-center gap-1 font-semibold text-[#14532D]">
                <Share className="w-3.5 h-3.5" /> Share
              </span>{" "}
              button in Safari.
            </li>
            <li>
              Scroll down and tap <strong className="text-[#14532D]">Add to Home Screen</strong>.
            </li>
            <li>
              Tap <strong className="text-[#14532D]">Add</strong> to open MARUTHAM as an app from your Home Screen.
            </li>
          </ol>
        ) : (
          <div className="mt-3 space-y-2.5 text-sm text-[#374B3C]">
            <p>
              Install MARUTHAM directly from your browser when using HTTPS (GitHub Pages or supported Chromium/Safari browsers):
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-xs">
              <li>
                <strong className="text-[#14532D]">Android Chrome / Edge:</strong> Open the browser menu (⋮) and tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
              </li>
              <li>
                <strong className="text-[#14532D]">Desktop Chrome / Edge:</strong> Click the <strong>Install</strong> icon in the address bar or browser menu → <strong>Install MARUTHAM</strong>.
              </li>
              <li>
                <strong className="text-[#14532D]">iPhone / iPad Safari:</strong> Tap <strong>Share</strong> → <strong>Add to Home Screen</strong>.
              </li>
            </ul>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full rounded-xl bg-[#14532D] py-2.5 text-sm font-semibold text-white hover:bg-[#166534] transition-colors"
        >
          Got it
        </button>
      </div>
    </div>
  );
}
