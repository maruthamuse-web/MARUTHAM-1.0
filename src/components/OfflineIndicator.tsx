import React, { useEffect, useRef, useState } from "react";
import { Wifi, WifiOff } from "lucide-react";
import { useLanguage } from "../context/LanguageContext";
import { useOnlineStatus } from "../hooks/useOnlineStatus";

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const { t } = useLanguage();
  const wasOfflineRef = useRef(false);
  const [showReconnected, setShowReconnected] = useState(false);

  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      setShowReconnected(false);
      return;
    }
    if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      setShowReconnected(true);
      window.dispatchEvent(new CustomEvent("marutham:network-reconnected"));
      const timer = window.setTimeout(() => setShowReconnected(false), 4000);
      return () => window.clearTimeout(timer);
    }
  }, [isOnline]);

  if (isOnline && !showReconnected) return null;

  if (showReconnected) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-16 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#166534] border border-[#BBF7D0]/50 px-3.5 py-2.5 text-xs font-semibold text-white shadow-lg"
      >
        <Wifi className="w-4 h-4 text-[#86EFAC] shrink-0" aria-hidden="true" />
        <span>{t("common.backOnline")}</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-16 md:bottom-4 left-4 right-4 sm:right-auto sm:max-w-md z-50 flex items-start gap-2.5 rounded-xl bg-[#14532D] border border-[#86EFAC]/40 px-3.5 py-2.5 text-xs text-white shadow-lg"
    >
      <WifiOff className="w-4 h-4 text-[#86EFAC] shrink-0 mt-0.5" aria-hidden="true" />
      <div className="space-y-0.5">
        <p className="font-semibold leading-snug">{t("common.offlineMode")}</p>
        <p className="text-[11px] text-emerald-100 leading-snug">{t("common.offlineLiveNotice")}</p>
      </div>
    </div>
  );
};
