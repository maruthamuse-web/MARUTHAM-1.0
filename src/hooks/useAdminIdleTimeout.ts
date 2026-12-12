import { useCallback, useEffect, useRef, useState } from "react";

export interface UseAdminIdleTimeoutOptions {
  /** Inactivity limit in milliseconds. Defaults to 15 minutes (900,000 ms). */
  timeoutMs?: number;
  /** Lead time before expiry to surface an inactivity warning banner. Defaults to 60 seconds. */
  warningMs?: number;
  /** Disable timer (e.g., while MFA gate is not yet unlocked). */
  enabled?: boolean;
  /** Invoked once when inactivity exceeds timeoutMs. */
  onTimeout: () => void | Promise<void>;
}

const ACTIVITY_EVENTS: Array<keyof WindowEventMap> = [
  "mousemove",
  "mousedown",
  "keydown",
  "scroll",
  "touchstart",
  "pointerdown",
];

export function useAdminIdleTimeout({
  timeoutMs = 15 * 60 * 1000,
  warningMs = 60 * 1000,
  enabled = true,
  onTimeout,
}: UseAdminIdleTimeoutOptions) {
  const [remainingMs, setRemainingMs] = useState<number>(timeoutMs);
  const lastActivityRef = useRef<number>(Date.now());
  const timedOutRef = useRef<boolean>(false);
  const onTimeoutRef = useRef(onTimeout);

  useEffect(() => {
    onTimeoutRef.current = onTimeout;
  }, [onTimeout]);

  const resetTimer = useCallback(() => {
    lastActivityRef.current = Date.now();
    timedOutRef.current = false;
    setRemainingMs(timeoutMs);
  }, [timeoutMs]);

  useEffect(() => {
    if (!enabled) {
      lastActivityRef.current = Date.now();
      timedOutRef.current = false;
      setRemainingMs(timeoutMs);
      return;
    }

    lastActivityRef.current = Date.now();
    timedOutRef.current = false;

    const handleActivity = () => {
      if (timedOutRef.current) return;
      lastActivityRef.current = Date.now();
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        const elapsed = Date.now() - lastActivityRef.current;
        if (elapsed >= timeoutMs && !timedOutRef.current) {
          timedOutRef.current = true;
          setRemainingMs(0);
          void onTimeoutRef.current();
        }
      }
    };

    for (const evt of ACTIVITY_EVENTS) {
      window.addEventListener(evt, handleActivity, { passive: true });
    }
    document.addEventListener("visibilitychange", handleVisibility);

    const interval = window.setInterval(() => {
      const elapsed = Date.now() - lastActivityRef.current;
      const nextRemaining = Math.max(0, timeoutMs - elapsed);
      setRemainingMs(nextRemaining);

      if (nextRemaining === 0 && !timedOutRef.current) {
        timedOutRef.current = true;
        void onTimeoutRef.current();
      }
    }, 1000);

    return () => {
      for (const evt of ACTIVITY_EVENTS) {
        window.removeEventListener(evt, handleActivity);
      }
      document.removeEventListener("visibilitychange", handleVisibility);
      window.clearInterval(interval);
    };
  }, [enabled, timeoutMs]);

  const remainingSeconds = Math.ceil(remainingMs / 1000);
  const isWarningVisible = enabled && remainingMs > 0 && remainingMs <= warningMs;

  const mins = Math.floor(remainingSeconds / 60);
  const secs = remainingSeconds % 60;
  const formattedRemaining = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

  return {
    remainingSeconds,
    isWarningVisible,
    formattedRemaining,
    resetTimer,
  };
}
