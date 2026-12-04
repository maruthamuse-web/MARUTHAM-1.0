import { ArrowRight, RotateCcw, Sprout, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface LoadingScreenProps {
  onComplete: () => void;
  contextLabel?: "homepage" | "admin";
}

const SPLASH_VIDEO_SRC =
  "/assets/aistudio/Marutham_cinematic_app_introduction_aedab8ed_17c5fd1f.mp4";

export function LoadingScreen({ onComplete, contextLabel = "homepage" }: LoadingScreenProps) {
  const [progress, setProgress] = useState(0);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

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
      }, 650);
      return () => clearTimeout(quickTimer);
    }

    // Fallback progress animation when video fails or takes too long to initialize
    if (!videoFailed) {
      const startGuard = setTimeout(() => {
        const el = videoRef.current;
        if (!el || el.readyState < 2) {
          // Video still not ready; try playing explicitly once, else keep fallback active
          el?.play().catch(() => {
            setVideoFailed(true);
          });
        }
      }, 2200);
      return () => clearTimeout(startGuard);
    }

    const start = performance.now();
    const duration = 2600;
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
        }, 320);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      if (timerId !== null) clearTimeout(timerId);
    };
  }, [videoFailed]);

  const handleTimeUpdate = () => {
    const el = videoRef.current;
    if (!el || !el.duration || Number.isNaN(el.duration)) return;
    const pct = Math.min(100, Math.max(0, Math.round((el.currentTime / el.duration) * 100)));
    setProgress(pct);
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

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#030806] px-5 py-6 text-[#F5F9F6] overflow-hidden"
      role="status"
      aria-live="polite"
      aria-label="Loading MARUTHAM Smart Agriculture Platform"
    >
      {/* Ambient Lighting & Subtle Grid */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 22% 24%, rgba(22, 163, 74, 0.22) 0%, transparent 48%), radial-gradient(circle at 78% 76%, rgba(245, 158, 11, 0.14) 0%, transparent 45%), linear-gradient(180deg, #030806 0%, #07150E 100%)",
        }}
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            "linear-gradient(to right, #34D399 1px, transparent 1px), linear-gradient(to bottom, #34D399 1px, transparent 1px)",
          backgroundSize: "40px 40px",
        }}
        aria-hidden="true"
      />

      {/* Top-Right Controls: Audio Toggle + Skip Intro */}
      <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20 flex items-center gap-2">
        {!videoFailed && !reducedMotion && (
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? "Unmute introduction audio" : "Mute introduction audio"}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/25 bg-[#0A1F14]/80 hover:bg-emerald-950 px-3 py-2 text-xs font-semibold text-emerald-100 backdrop-blur transition-colors min-h-[38px]"
          >
            {muted ? (
              <VolumeX className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-[#f59e0b]" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{muted ? "Sound Off" : "Sound On"}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => onCompleteRef.current()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/25 bg-[#0A1F14]/80 hover:bg-emerald-950 px-3.5 py-2 text-xs font-semibold text-emerald-100 backdrop-blur transition-colors min-h-[38px]"
        >
          <span>Skip Intro</span>
          <ArrowRight className="w-3.5 h-3.5 text-[#f59e0b]" aria-hidden="true" />
        </button>
      </div>

      <div className="relative z-10 w-full max-w-xl flex flex-col items-center text-center">
        {/* MARUTHAM Brand Emblem */}
        <div className="flex items-center gap-3.5 mb-4">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#0f4c29] to-[#16A34A] border border-emerald-400/35 flex items-center justify-center text-white shadow-[0_0_28px_rgba(22,163,74,0.45)] shrink-0">
            <Sprout className="w-6 h-6 text-[#FDE68A]" />
          </div>
          <div className="text-left">
            <span className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white block leading-none">
              MARUTHAM
            </span>
            <span className="text-[11px] font-medium tracking-wide text-emerald-300/90 mt-1 block">
              {contextLabel === "admin"
                ? "Smart Agriculture Operations Console"
                : "Pan-India Smart Agriculture Intelligence"}
            </span>
          </div>
        </div>

        {/* Cinematic Introduction Video + Graceful SVG Fallback */}
        <div className="relative w-full rounded-2xl border border-emerald-500/30 bg-[#07140E]/90 p-2 sm:p-3 mb-4 overflow-hidden shadow-[0_20px_60px_rgba(0,0,0,0.65)]">
          {!videoFailed && !reducedMotion && (
            <video
              ref={videoRef}
              src={SPLASH_VIDEO_SRC}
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
                setTimeout(() => onCompleteRef.current(), 220);
              }}
              onError={() => setVideoFailed(true)}
              className="w-full aspect-video rounded-xl object-cover bg-[#040C08]"
            />
          )}

          {(videoFailed || reducedMotion || !videoPlaying) && (
            <div
              className={`rounded-xl bg-[#040C08] border border-emerald-500/20 p-3 ${
                !videoFailed && !reducedMotion ? "absolute inset-2 sm:inset-3 pointer-events-none" : ""
              }`}
            >
              <svg viewBox="0 0 380 165" className="w-full h-auto" aria-hidden="true">
                <defs>
                  <linearGradient id="skyDark" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#040D09" />
                    <stop offset="100%" stopColor="#0B2418" />
                  </linearGradient>
                  <linearGradient id="sunGlow" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#FBBF24" />
                    <stop offset="100%" stopColor="#D97706" />
                  </linearGradient>
                </defs>

                <rect x="0" y="0" width="380" height="92" rx="8" fill="url(#skyDark)" />
                <path
                  d="M28 52 Q190 8 352 44"
                  fill="none"
                  stroke="#34D399"
                  strokeOpacity="0.3"
                  strokeWidth="1.2"
                  strokeDasharray="4 4"
                />
                <circle cx="96" cy="29" r="3" fill="#34D399" opacity="0.9" />
                <circle cx="312" cy="36" r="22" fill="#F59E0B" opacity="0.16" />
                <circle cx="312" cy="36" r="13" fill="url(#sunGlow)" opacity="0.92" />

                <path d="M0 92 Q85 60 175 88 T380 82 L380 96 L0 96 Z" fill="#0B2E1B" />
                <path d="M0 95 Q125 70 250 90 T380 88 L380 100 L0 100 Z" fill="#103E25" />
                <rect x="0" y="92" width="380" height="73" rx="6" fill="#081C12" />

                <line x1="18" y1="108" x2="362" y2="108" stroke="#34D399" strokeWidth="2.2" strokeLinecap="round" className="animate-furrow" />
                <line x1="18" y1="122" x2="362" y2="122" stroke="#10B981" strokeWidth="2.2" strokeLinecap="round" className="animate-furrow" />
                <line x1="18" y1="136" x2="362" y2="136" stroke="#059669" strokeWidth="2.2" strokeLinecap="round" className="animate-furrow" />
                <line x1="18" y1="150" x2="362" y2="150" stroke="#92400E" strokeWidth="1.8" strokeDasharray="6 6" strokeLinecap="round" />

                <g className="animate-sprout" fill="#4ADE80">
                  <path d="M58 108 Q54 99 48 100 Q55 104 58 108 Z" />
                  <path d="M58 108 Q62 99 68 100 Q61 104 58 108 Z" />
                  <path d="M118 108 Q114 99 108 100 Q115 104 118 108 Z" />
                  <path d="M118 108 Q122 99 128 100 Q121 104 118 108 Z" />
                </g>

                <g className="animate-plough">
                  <rect x="218" y="94" width="28" height="16" rx="6" fill="#92400E" />
                  <circle cx="248" cy="97" r="6" fill="#78350F" />
                  <path d="M250 92 Q254 87 257 90" stroke="#FDE68A" strokeWidth="1.8" fill="none" />
                  <line x1="227" y1="98" x2="186" y2="120" stroke="#D97706" strokeWidth="2.4" />
                  <path d="M180 120 L191 120 L185 130 Z" fill="#F59E0B" />
                  <line x1="185" y1="120" x2="168" y2="101" stroke="#D97706" strokeWidth="2.4" />
                  <circle cx="164" cy="80" r="6" fill="#B45309" />
                  <path d="M157 78 Q164 70 171 78 Z" fill="#F8FAFC" />
                  <rect x="159" y="86" width="10" height="16" rx="3" fill="#16A34A" />
                  <line x1="166" y1="90" x2="172" y2="102" stroke="#B45309" strokeWidth="2.5" strokeLinecap="round" />
                  <path d="M159 101 L169 101 L171 117 L157 117 Z" fill="#E2E8F0" />
                  <line x1="161" y1="117" x2="159" y2="124" stroke="#B45309" strokeWidth="2.2" />
                  <line x1="167" y1="117" x2="170" y2="124" stroke="#B45309" strokeWidth="2.2" />
                </g>
              </svg>
            </div>
          )}
        </div>

        <h1 className="font-display text-xl sm:text-2xl font-semibold text-white tracking-tight text-balance mb-1.5">
          Growing a Smarter Agricultural Future
        </h1>
        <p className="text-xs sm:text-sm text-emerald-100/75 mb-4 max-w-md">
          Synchronizing district weather, crop diagnostics, verified schemes, and farm telemetry across India
        </p>

        {/* Progress Bar */}
        <div className="w-full bg-emerald-950/90 border border-emerald-500/25 rounded-full h-2.5 overflow-hidden mb-2">
          <div
            className="bg-gradient-to-r from-[#16A34A] via-[#34D399] to-[#f59e0b] h-full rounded-full transition-all duration-150 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className="w-full flex items-center justify-between text-xs text-emerald-200/80 font-mono tabular-nums">
          <span>MARUTHAM Real-Time Sync</span>
          <span className="font-semibold text-[#FBBF24]">{progress}%</span>
        </div>

        <button
          type="button"
          onClick={() => onCompleteRef.current()}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#0f4c29] hover:bg-[#166534] border border-emerald-400/35 text-white text-xs font-semibold px-5 py-2.5 min-h-[44px] transition-colors focus-visible:outline-2 focus-visible:outline-[#f59e0b]"
        >
          <RotateCcw className="w-3.5 h-3.5 text-[#f59e0b]" aria-hidden="true" />
          <span>Continue to {contextLabel === "admin" ? "Admin Console" : "MARUTHAM"}</span>
        </button>
      </div>
    </div>
  );
}
