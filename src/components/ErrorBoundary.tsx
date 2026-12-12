import { AlertCircle } from "lucide-react";
import React from "react";

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): State {
    let display = error.message || "An unexpected application error occurred.";
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string; path?: string };
      if (parsed.error) {
        display = `Firebase ${parsed.operationType || "operation"} failed on ${parsed.path || "database"}: ${parsed.error}`;
      }
    } catch {
      // keep standard message
    }
    return { hasError: true, message: display };
  }

  private handleRecoverReload = async () => {
    try {
      if (typeof caches !== "undefined") {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key).catch(() => false)));
      }
      if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((reg) => reg.unregister().catch(() => false)));
      }
    } catch {
      // Non-fatal recovery cleanup
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F7FAF7] px-4">
          <div className="max-w-lg w-full rounded-2xl border border-[#FECACA] bg-white p-6 space-y-4 shadow-sm">
            <div className="flex items-center gap-2.5 text-[#991B1B]">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h1 className="font-display text-lg font-bold">Application Error</h1>
            </div>
            <p className="text-sm text-[#334438] leading-relaxed break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => void this.handleRecoverReload()}
              className="px-4 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-sm font-semibold min-h-[44px]"
            >
              Reload MARUTHAM
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
