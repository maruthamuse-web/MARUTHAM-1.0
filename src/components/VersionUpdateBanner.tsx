import { RefreshCw, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { useLanguage } from "../context/LanguageContext";
import { assetUrl } from "../utils/runtimeHelpers";

interface VersionPayload {
  version?: string;
  buildId?: string;
  builtAt?: string;
}

const CURRENT_BUILD_ID = typeof __APP_BUILD_ID__ !== "undefined" ? __APP_BUILD_ID__ : "dev";
const CURRENT_VERSION = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "1.0.0";

export function VersionUpdateBanner() {
  const { t } = useLanguage();
  const [remoteUpdateDetected, setRemoteUpdateDetected] = useState(false);
  const [remoteVersionLabel, setRemoteVersionLabel] = useState<string>("");
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);

  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        registrationRef.current = registration;
      }
    },
    onRegisterError(err) {
      console.warn("MARUTHAM service worker registration skipped:", err);
    },
  });

  const handleApplyUpdate = useCallback(async () => {
    if (applyingUpdate) return;
    setApplyingUpdate(true);

    try {
      if (typeof caches !== "undefined") {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => !k.includes("fonts"))
            .map((k) => caches.delete(k).catch(() => false))
        );
      }
    } catch {
      // Non-fatal cache cleanup
    }

    try {
      if (needRefresh) {
        await updateServiceWorker(true);
      } else if (registrationRef.current?.waiting) {
        registrationRef.current.waiting.postMessage({ type: "SKIP_WAITING" });
      }
    } catch {
      // Fallback straight to reload
    }

    window.setTimeout(() => {
      window.location.reload();
    }, 400);
  }, [applyingUpdate, needRefresh, updateServiceWorker]);

  const checkRemoteVersion = useCallback(async () => {
    try {
      if (registrationRef.current) {
        await registrationRef.current.update().catch(() => {});
      }
      const res = await fetch(`${assetUrl("/version.json")}?t=${Date.now()}`, {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      if (!res.ok) return;
      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) return;
      const data = (await res.json()) as VersionPayload;
      if (data.buildId && data.buildId !== CURRENT_BUILD_ID && CURRENT_BUILD_ID !== "dev") {
        setRemoteUpdateDetected(true);
        setRemoteVersionLabel(data.version ? `v${data.version}` : "Latest");
        // Automatically apply update across devices
        void handleApplyUpdate();
      }
    } catch {
      // Ignore offline/network failures silently
    }
  }, [handleApplyUpdate]);

  useEffect(() => {
    if (needRefresh) {
      void handleApplyUpdate();
    }
  }, [needRefresh, handleApplyUpdate]);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      void checkRemoteVersion();
    }, 2000);

    const intervalId = window.setInterval(() => {
      void checkRemoteVersion();
    }, 30 * 1000); // Check every 30 seconds

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void checkRemoteVersion();
      }
    };
    const onFocus = () => {
      void checkRemoteVersion();
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    let onControllerChange: (() => void) | null = null;
    if ("serviceWorker" in navigator) {
      onControllerChange = () => {
        window.location.reload();
      };
      navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    }

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      if (onControllerChange && "serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      }
    };
  }, [checkRemoteVersion]);

  const hasUpdate = needRefresh || remoteUpdateDetected || applyingUpdate;
  if (!hasUpdate) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-16 md:bottom-5 right-3 left-3 sm:left-auto sm:max-w-sm z-40 rounded-2xl border border-[#16A34A] bg-[#0F3D21] text-white p-3.5 shadow-2xl animate-pulse"
    >
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
          <Sparkles className="w-4 h-4 text-[#FDE68A]" aria-hidden="true" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs sm:text-sm font-bold leading-snug">
            Updating Marutham {remoteVersionLabel || `(${CURRENT_VERSION})`}...
          </p>
          <p className="text-[11px] text-emerald-200 mt-0.5">
            Applying latest code changes automatically across this device.
          </p>
        </div>
        <RefreshCw className="w-4 h-4 text-[#86EFAC] animate-spin shrink-0" aria-hidden="true" />
      </div>
    </div>
  );
}
