import { ArrowRight, Sprout, Volume2, VolumeX } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { assetUrl } from "../utils/runtimeHelpers";

interface LoadingScreenProps {
  onComplete: () => void;
  contextLabel?: "homepage" | "admin";
}

const VIDEO_MOBILE_SRC = assetUrl("/assets/media/marutham_intro_mobile.mp4");
const VIDEO_TABLET_SRC = assetUrl("/assets/media/marutham_intro_tablet.mp4");
const VIDEO_DESKTOP_SRC = assetUrl(
  "/assets/aistudio/Marutham_cinematic_app_introduction_aedab8ed_17c5fd1f.mp4"
);
const POSTER_WEBP_SRC = assetUrl("/assets/media/marutham_intro_poster.webp");
const POSTER_JPG_SRC = assetUrl("/assets/media/marutham_intro_poster.jpg");

interface NetworkInformationLike {
  effectiveType?: string;
  saveData?: boolean;
}

function selectInitialVideoSource(): string {
  if (typeof window === "undefined") return VIDEO_MOBILE_SRC;

  const navWithConnection = navigator as Navigator & { connection?: NetworkInformationLike };
  const effectiveType = navWithConnection.connection?.effectiveType || "";
  const saveData = Boolean(navWithConnection.connection?.saveData);
  const width = window.innerWidth || 390;

  if (saveData || effectiveType === "slow-2g" || effectiveType === "2g" || effectiveType === "3g") {
    return VIDEO_MOBILE_SRC;
  }
  if (width <= 640) {
    return VIDEO_MOBILE_SRC;
  }
  if (width <= 1100) {
    return VIDEO_TABLET_SRC;
  }
  return VIDEO_DESKTOP_SRC;
}

export function LoadingScreen({ onComplete, contextLabel = "homepage" }: LoadingScreenProps) {
  const initialSrc = useMemo(() => selectInitialVideoSource(), []);
  const [videoSrc, setVideoSrc] = useState<string>(initialSrc);
  const [posterSrc, setPosterSrc] = useState<string>(POSTER_WEBP_SRC);
  const [progress, setProgress] = useState(0);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  // Lock background page scroll cleanly while full-screen intro plays
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    const mq =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    const isReduced = Boolean(mq?.matches);
    setReducedMotion(isReduced);

    if (isReduced) {
      setProgress(100);
      const quickTimer = setTimeout(() => {
        onCompleteRef.current();
      }, 500);
      return () => clearTimeout(quickTimer);
    }

    if (!videoFailed) {
      const startGuard = setTimeout(() => {
        const el = videoRef.current;
        if (!el || el.readyState < 2 || el.paused) {
          el?.play().catch(() => {
            if (videoSrc !== VIDEO_MOBILE_SRC) {
              setVideoSrc(VIDEO_MOBILE_SRC);
            } else {
              setVideoFailed(true);
            }
          });
        }
      }, 1200);
      const maxSafetyTimer = setTimeout(() => {
        onCompleteRef.current();
      }, 9000);
      return () => {
        clearTimeout(startGuard);
        clearTimeout(maxSafetyTimer);
      };
    }

    // Smooth fallback completion timer when video playback is unavailable
    const start = performance.now();
    const duration = 1100;
    let rafId = 0;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const tick = (now: number) => {
      const elapsed = now - start;
      const pct = Math.min(100, Math.round((elapsed / duration) * 100));
      setProgress(pct);
      if (pct < 100) {
        rafId = requestAnimationFrame(tick);
      } else {
        timerId = setTimeout(() => {
          onCompleteRef.current();
        }, 180);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      if (timerId !== null) clearTimeout(timerId);
    };
  }, [videoFailed, videoSrc]);

  const handleTimeUpdate = () => {
    const el = videoRef.current;
    if (!el || !el.duration || Number.isNaN(el.duration)) return;
    const pct = Math.min(100, Math.max(0, Math.round((el.currentTime / el.duration) * 100)));
    setProgress(pct);
  };

  const handleVideoError = () => {
    if (videoSrc !== VIDEO_MOBILE_SRC) {
      setVideoSrc(VIDEO_MOBILE_SRC);
      return;
    }
    setVideoFailed(true);
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    if (videoRef.current) {
      videoRef.current.muted = nextMuted;
      if (!nextMuted && videoRef.current.paused) {
        videoRef.current.play().catch(() => {});
      }
    }
  };

  const content = (
    <div
      className="fixed inset-0 w-screen h-screen min-h-[100dvh] z-[999999] flex flex-col justify-between bg-[#030806] text-[#F5F9F6] overflow-hidden select-none"
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: "100vw",
        minHeight: "100vh",
        height: "100dvh",
        margin: 0,
        padding: 0,
        zIndex: 999999,
      }}
      role="status"
      aria-live="polite"
      aria-label="Loading MARUTHAM Smart Agriculture Platform"
    >
      {/* Instant Full-Bleed Poster Backdrop (prevents blank flash while video buffers or on fallback) */}
      <img
        src={posterSrc}
        alt=""
        aria-hidden="true"
        decoding="sync"
        fetchPriority="high"
        onError={() => {
          if (posterSrc !== POSTER_JPG_SRC) {
            setPosterSrc(POSTER_JPG_SRC);
          }
        }}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
          height: "100%",
          objectFit: "cover",
          objectPosition: "center",
        }}
        className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-300 pointer-events-none ${
          videoPlaying && !videoFailed && !reducedMotion ? "opacity-0" : "opacity-100"
        }`}
      />

      {/* True Full-Screen Edge-to-Edge Responsive Video Layer */}
      {!videoFailed && !reducedMotion && (
        <video
          ref={videoRef}
          key={videoSrc}
          src={videoSrc}
          poster={posterSrc}
          muted={muted}
          playsInline
          autoPlay
          preload="auto"
          onLoadedData={() => {
            setVideoPlaying(true);
            videoRef.current?.play().catch(() => {});
          }}
          onPlaying={() => setVideoPlaying(true)}
          onTimeUpdate={handleTimeUpdate}
          onEnded={() => {
            setProgress(100);
            setTimeout(() => onCompleteRef.current(), 120);
          }}
          onError={handleVideoError}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "center",
          }}
          className="absolute inset-0 w-full h-full object-cover object-center bg-transparent z-0 pointer-events-none"
        />
      )}

      {/* Subtle Full-Bleed Edge Scrim for Legible Minimal Controls */}
      <div
        className="pointer-events-none absolute inset-0 z-10"
        style={{
          background:
            "linear-gradient(180deg, rgba(3,8,6,0.55) 0%, rgba(3,8,6,0.04) 28%, rgba(3,8,6,0.04) 72%, rgba(3,8,6,0.65) 100%)",
        }}
        aria-hidden="true"
      />

      {/* Unboxed Safe-Area Top Bar: Brand Identity + Sound Toggle */}
      <div className="relative z-20 w-full flex items-center justify-between px-4 sm:px-8 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-2.5 drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
          <Sprout className="w-6 h-6 text-[#34D399] shrink-0" aria-hidden="true" />
          <div className="leading-tight">
            <span className="font-display text-base sm:text-xl font-bold tracking-tight text-white block">
              MARUTHAM
            </span>
            <span className="text-[11px] font-medium text-emerald-200/90 block">
              {contextLabel === "admin" ? "Operations Console" : "Smart Agriculture Platform"}
            </span>
          </div>
        </div>

        {!videoFailed && !reducedMotion && (
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? "Unmute introduction audio" : "Mute introduction audio"}
            className="inline-flex items-center gap-2 rounded-full bg-black/40 hover:bg-black/65 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-sm transition-colors min-h-[44px] min-w-[44px] justify-center cursor-pointer"
          >
            {muted ? (
              <VolumeX className="w-4 h-4 text-emerald-300" aria-hidden="true" />
            ) : (
              <Volume2 className="w-4 h-4 text-[#FBBF24]" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{muted ? "Sound Off" : "Sound On"}</span>
          </button>
        )}
      </div>

      {/* Bottom Right Minimal Skip Action + Edge-to-Edge Slim Progress Line */}
      <div className="relative z-20 w-full">
        <div className="flex items-center justify-end px-4 sm:px-8 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => onCompleteRef.current()}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-black/50 hover:bg-[#14532D] text-white px-5 py-2.5 text-sm font-semibold backdrop-blur-md transition-all hover:scale-[1.02] active:scale-[0.98] min-h-[44px] cursor-pointer"
          >
            <span>Skip Intro</span>
            <ArrowRight className="w-4 h-4 text-[#FBBF24]" aria-hidden="true" />
          </button>
        </div>

        {/* Full-Width Hairline Progress Indicator */}
        <div className="w-full h-[3px] bg-white/15 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-[#16A34A] via-[#34D399] to-[#FBBF24] transition-all duration-150 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>
    </div>
  );

  if (typeof document !== "undefined" && document.body) {
    return createPortal(content, document.body);
  }
  return content;
}
